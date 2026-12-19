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

/** Passphrase in an attributes.xml text, or null when absent, empty or not usable in a gRPC header. */
export function parsePassphrase(xml: string): string | null {
  for (const tag of xml.match(/<Attr\b[^>]*>/gi) ?? []) {
    if (!new RegExp(`\\bname\\s*=\\s*(["'])${ATTR}\\1`, 'i').test(tag)) continue;
    const v = tag.match(/\bvalue\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    const pass = decodeXml(v?.[1] ?? v?.[2] ?? '').trim();
    // gRPC metadata values are printable ASCII
    return /^[\x20-\x7e]+$/.test(pass) ? pass : null;
  }
  return null;
}

/** Child directory by name, ignoring case (the game writes `user` or `USER` depending on version). */
function child(dir: string, name: string): string | null {
  const hit = fs.readdirSync(dir).find((n) => n.toLowerCase() === name);
  return hit ? path.join(dir, hit) : null;
}

/** Read the passphrase of the install in `channelDir` (the folder holding Game.log). Newest profile wins. */
export function readGamePassphrase(channelDir: string): string | null {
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
      const pass = parsePassphrase(fs.readFileSync(file, 'utf8'));
      if (pass) return pass;
    }
  } catch {
    // Missing folder, or the game is writing the file right now: the next connection attempt reads it again.
  }
  return null;
}

/** True only for this PC (127.0.0.0/8): the passphrase is never sent anywhere else. */
export function isLoopbackAddress(address: string): boolean {
  const m = address.match(/^(127\.\d{1,3}\.\d{1,3}\.\d{1,3}|localhost):\d{1,5}$/i);
  return !!m;
}
