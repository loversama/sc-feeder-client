/**
 * The gear worn last, read from the game's older logs: for when neither today's Game.log nor the kept file names
 * any (a game that was only started, or a first start of the app). Read only, newest log first, a few at most, in
 * pieces so that the app stays responsive. Nothing from a log leaves this PC.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { KIT_SLOTS, KitReader, kitView, type Kit } from '../../shared/telemetry/kit';
import type { LiveKit } from './kit-store';

const LOGS = 8;
const PIECE = 1024 * 1024;
const PLAYER = /<AccountLoginCharacterStatus_Character>.*?\bname (\S+) -/;

/** More than an undersuit, and not left on a body. */
const worthShowing = (kit: Kit) => KIT_SLOTS.some((s) => s !== 'undersuit' && kit.slots[s] && !kit.slots[s]!.lost);

/** The last state of one log that was worth showing, and whose log it is. */
async function read(file: string): Promise<{ kit: Kit | null; player: string | null }> {
  const reader = new KitReader();
  let kit: Kit | null = null;
  let player: string | null = null;
  let rest = '';
  const take = (line: string) => {
    const who = line.includes('<AccountLoginCharacterStatus_Character>') ? PLAYER.exec(line) : null;
    if (who) player = who[1];
    reader.line(line);
    // copied: going back to the menu or dying changes the reader's own
    if (line.includes('<AttachmentReceived>') && worthShowing(reader.kit))
      kit = { ...reader.kit, slots: Object.fromEntries(Object.entries(reader.kit.slots).map(([s, i]) => [s, i && { ...i }])) };
  };
  const handle = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(PIECE);
    for (;;) {
      const { bytesRead } = await handle.read(buf, 0, PIECE, null);
      if (!bytesRead) break;
      const lines = (rest + buf.toString('latin1', 0, bytesRead)).split('\n');
      rest = lines.pop()!;
      lines.forEach(take);
    }
    take(rest);
  } finally {
    await handle.close();
  }
  return { kit, player };
}

/** For `who`: signed in without a game name. The logs count if all that are read name one and the same player. */
export const ONLY_PLAYER = Symbol('only player');

/**
 * `who` = the signed-in account's game name: only its logs count. null = nobody ever signed in here, so the logs on
 * this PC are the player's own.
 */
export async function wornFromBackups(logPath: string, who: string | null | typeof ONLY_PLAYER, nameOf: (cls: string) => string): Promise<{ kit: LiveKit; at: number } | null> {
  const dir = path.join(path.dirname(logPath), 'logbackups');
  const found: Array<{ file: string; at: number }> = [];
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    // game sessions only (the folder also holds e.g. "PSOCacheGen Build(...).log")
    if (!/^Game.*\.log$/i.test(name)) continue;
    const file = path.join(dir, name);
    const stat = await fs.stat(file).catch(() => null);
    if (stat) found.push({ file, at: stat.mtimeMs });
  }
  const players = new Set<string>();
  let worn: { kit: LiveKit; at: number } | null = null;
  for (const { file, at } of found.sort((a, b) => b.at - a.at).slice(0, LOGS)) {
    const log = await read(file).catch(() => null);
    if (!log) continue;
    const player = log.player?.toLowerCase();
    if (player) players.add(player);
    if (who === ONLY_PLAYER) {
      if (players.size > 1) return null;
    } else if (who !== null && player !== who.toLowerCase()) continue;
    // without a name to compare, the log the gear comes from must still name its player
    if (!log.kit || worn || (who === ONLY_PLAYER && !player)) continue;
    worn = { at: Math.round(at), kit: { ...kitView(log.kit, nameOf), injuries: {} } };
    if (who !== ONLY_PLAYER) break;
  }
  return worn;
}
