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
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { cfgFlag, cfgValue, PASSPHRASE_CFG_KEY, TELEMETRY_CFG_KEY } from './user-cfg';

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

/** The profiles' attributes.xml of the install in `channelDir` (the folder holding Game.log), newest first. */
function profileFiles(channelDir: string): Array<{ file: string; mtime: number; size: number }> {
  try {
    let dir: string | null = channelDir;
    for (const part of ['user', 'client', '0', 'profiles']) {
      dir = child(dir, part);
      if (!dir) return [];
    }
    const files: Array<{ file: string; mtime: number; size: number }> = [];
    for (const profile of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!profile.isDirectory()) continue;
      const file = child(path.join(dir, profile.name), 'attributes.xml');
      if (!file) continue;
      const st = fs.statSync(file);
      files.push({ file, mtime: st.mtimeMs, size: st.size });
    }
    return files.sort((a, b) => b.mtime - a.mtime);
  } catch {
    return [];
  }
}

/** The first answer the profiles give, newest first. */
function fromProfiles<T>(channelDir: string, read: (xml: string) => T | null): T | null {
  try {
    for (const { file, size } of profileFiles(channelDir)) {
      if (size > MAX_PROFILE_BYTES) continue;
      const found = read(fs.readFileSync(file, 'utf8'));
      if (found !== null) return found;
    }
  } catch {
    // The game is writing the file right now: the next connection attempt reads it again.
  }
  return null;
}

/** Changes whenever user.cfg or a profile is written. Only times and sizes, nothing of what is in them. */
export function gameFilesStamp(channelDir: string): string {
  const files = profileFiles(channelDir);
  try {
    const st = fs.statSync(path.join(channelDir, 'user.cfg'));
    files.push({ file: 'user.cfg', mtime: st.mtimeMs, size: st.size });
  } catch {
    // no user.cfg
  }
  return files.map((f) => `${f.mtime}:${f.size}`).join(' ');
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

/** Is telemetry on (user.cfg or the game's own switch), and is there a passphrase yet? */
export function readGameSetup(channelDir: string): { on: boolean; passphrase: boolean } {
  let cfg = false;
  try {
    cfg = cfgFlag(fs.readFileSync(path.join(channelDir, 'user.cfg'), 'utf8'), TELEMETRY_CFG_KEY);
  } catch {
    // no user.cfg
  }
  return { on: cfg || readGameSwitch(channelDir), passphrase: readGamePassphrases(channelDir).length > 0 };
}

/** Each passphrase is tried this often before the player is told. */
export const ROUNDS = 3;
/** And not before this long after the first refusal: the game may not have saved a new one yet. */
export const PATIENCE_MS = 60_000;

/**
 * Which of them to send: the next one each time the game has refused, until that has gone on for `ROUNDS` rounds and
 * `PATIENCE_MS`, then the game's own again. A changed passphrase or a connection starts over. Holds a count and a digest, never a passphrase.
 */
export class PassphraseChoice {
  #refusals = 0;
  #count = 0;
  #digest = '';
  #since: number | null = null;
  constructor(private read: () => string[], private now: () => number = Date.now) {}

  get(): string | null {
    const all = this.read();
    const digest = createHash('sha256').update(all.join('\0')).digest('hex');
    if (digest !== this.#digest) {
      this.#digest = digest;
      this.accepted();
      this.#count = all.length;
    }
    return all.length ? all[this.stuck ? 0 : this.#refusals % all.length] : null;
  }

  refused(): void {
    this.#since ??= this.now();
    this.#refusals++;
  }

  /** The game has taken one. */
  accepted(): void {
    this.#refusals = 0;
    this.#since = null;
  }

  /** Every one has been refused `ROUNDS` times, and for `PATIENCE_MS` by now. */
  get stuck(): boolean {
    return this.#count > 0 && this.#refusals >= ROUNDS * this.#count && this.now() - this.#since! >= PATIENCE_MS;
  }
}

/** True only for this PC (127.0.0.0/8): the passphrase is never sent anywhere else. */
export function isLoopbackAddress(address: string): boolean {
  const m = address.match(/^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost):\d{1,5}$/i);
  return !!m;
}
