/**
 * The game's telemetry passphrase (Star Citizen 5.0.205+).
 *
 * Every call to the local telemetry service must carry `authorization: Bearer <passphrase>`. The game
 * shows the passphrase under Options > Comms and saves it in the player's profile:
 *   <channel folder>/user/client/0/Profiles/<profile>/attributes.xml
 *     <Attr name="GameTelemetryPassphrase" value="..."/>
 *
 * It is a secret: it is read when a call is made, sent only to a loopback address, and never logged,
 * stored, shown or uploaded. Nothing in this file may put it in an error message.
 * Electron-free so it is unit-tested.
 */
import fs from 'node:fs';
import path from 'node:path';
import { cfgValue, PASSPHRASE_CFG_KEY } from './user-cfg';

const ATTR = 'GameTelemetryPassphrase';
const MAX_PROFILE_BYTES = 4 * 1024 * 1024;

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

function decodeXml(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(amp|lt|gt|quot|apos));/gi, (all, hex, dec, name) => {
    if (name) return ENTITIES[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** A value usable in a gRPC header (printable ASCII), or null. */
const usable = (value: string | null) => {
  const v = (value ?? '').trim();
  return /^[\x20-\x7e]+$/.test(v) ? v : null;
};

/** `value` of `<Attr name="...">` in an attributes.xml text; null when the attribute is not there. */
function attr(xml: string, name: string): string | null {
  for (const tag of xml.match(/<Attr\b[^>]*>/gi) ?? []) {
    if (!new RegExp(`\\bname\\s*=\\s*(["'])${name}\\1`, 'i').test(tag)) continue;
    const v = tag.match(/\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    return decodeXml(v?.[1] ?? v?.[2] ?? '');
  }
  return null;
}

/** Passphrase in an attributes.xml text, or null when absent, empty or not usable. */
export const parsePassphrase = (xml: string): string | null => usable(attr(xml, ATTR));

/** Child directory by name, ignoring case (the game writes `user` or `USER` depending on version). */
function child(dir: string, name: string): string | null {
  const hit = fs.readdirSync(dir).find((n) => n.toLowerCase() === name);
  return hit ? path.join(dir, hit) : null;
}

/** The first answer the profiles of the install in `channelDir` (the folder holding Game.log) give, newest first. */
function fromProfiles<T>(channelDir: string, read: (xml: string) => T | null): T | null {
  try {
    let dir: string | null = channelDir;
    for (const part of ['user', 'client', '0', 'profiles']) {
      dir = child(dir, part);
      if (!dir) return null;
    }
    const files: Array<{ file: string; mtime: number }> = [];
    for (const profile of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!profile.isDirectory()) continue;
      const file = child(path.join(dir, profile.name), 'attributes.xml');
      if (!file) continue;
      const st = fs.statSync(file);
      if (st.size <= MAX_PROFILE_BYTES) files.push({ file, mtime: st.mtimeMs });
    }
    for (const { file } of files.sort((a, b) => b.mtime - a.mtime)) {
      const found = read(fs.readFileSync(file, 'utf8'));
      if (found !== null) return found;
    }
  } catch {
    // Missing folder, or the game is writing the file right now: the next connection attempt reads it again.
  }
  return null;
}

/** What the game saved itself. */
export const readGamePassphrase = (channelDir: string): string | null => fromProfiles(channelDir, parsePassphrase);

/** The game's own switch (Options > Comms > Game Telemetry), as saved in the profile. */
export const readGameSwitch = (channelDir: string): boolean =>
  fromProfiles(channelDir, (xml) => {
    const v = attr(xml, 'GameTelemetryEnabled');
    return v === null ? null : /^(1|true)$/i.test(v.trim());
  }) === true;

/** Every passphrase there is for this install: the game's own, then the one in user.cfg. Never logged or kept. */
export function readGamePassphrases(channelDir: string): string[] {
  let cfg: string | null = null;
  try {
    cfg = usable(cfgValue(fs.readFileSync(path.join(channelDir, 'user.cfg'), 'utf8'), PASSPHRASE_CFG_KEY));
  } catch {
    // no user.cfg
  }
  return [...new Set([readGamePassphrase(channelDir), cfg].filter((p): p is string => !!p))];
}

/** Which of them to send: the next one each time the game has refused. Holds a count, never a passphrase. */
export class PassphraseChoice {
  #refusals = 0;
  constructor(private read: () => string[]) {}

  get(): string | null {
    const all = this.read();
    return all.length ? all[this.#refusals % all.length] : null;
  }

  refused(): void {
    this.#refusals++;
  }
}

/** True only for this PC (127.0.0.0/8): the passphrase is never sent anywhere else. */
export function isLoopbackAddress(address: string): boolean {
  const m = address.match(/^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost):\d{1,5}$/i);
  return !!m;
}
