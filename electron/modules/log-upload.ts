/**
 * How much of a Game.log the server already has. Without it every start of VOIDLOG sent the whole log again, and
 * the server answered with a copy of every event in it. Pure, so the rules can be tested without a game.
 */
import { createHash } from 'node:crypto';

export type UploadRecord = { id: string; sent: number; at: number };
export type UploadRecords = Record<string, UploadRecord>;

/** The game writes a new log on every launch; its first lines (with their times) tell one from another. */
const HEAD_BYTES = 1024;
/** Sent again on a restart, in case the last chunk was lost with the connection. The server ignores what it has. */
export const OVERLAP_BYTES = 64 * 1024;
const MAX_RECORDS = 12;

/** undefined while the log is too short to be told apart from another one. */
export const logIdentity = (content: Buffer): string | undefined =>
  content.length < HEAD_BYTES ? undefined : createHash('sha1').update(content.subarray(0, HEAD_BYTES)).digest('hex');

/**
 * The part of a whole log to send now. The server keeps its place in a session but not everything across its own
 * restarts, so the lines it learns the player and game version from go first; they make no events.
 */
export function toUpload(content: Buffer, record: UploadRecord | undefined, id: string): string {
  if (!id || !record || record.id !== id || record.sent > content.length) return content.toString('utf8');
  const from = record.sent - OVERLAP_BYTES;
  if (from <= 0) return content.toString('utf8');
  const start = content.indexOf(0x0a, from) + 1; // whole lines only
  if (start <= 0) return contextLines(content);
  return contextLines(content.subarray(0, start)) + content.subarray(start).toString('utf8');
}

const CONTEXT = [/--system-trace-env-id=/, /<AccountLoginCharacterStatus_Character>/, /Loading GameModeRecord=/];

function contextLines(content: Buffer): string {
  const last: string[] = [];
  for (const line of content.toString('utf8').split('\n')) {
    const i = CONTEXT.findIndex((re) => re.test(line));
    if (i >= 0) last[i] = line;
  }
  return last.filter(Boolean).map((l) => `${l}\n`).join('');
}

/** Records after `sent` bytes of the log at `path` reached the server. Only the most recent logs are kept. */
export function recordSent(records: UploadRecords, path: string, id: string, sent: number, now = Date.now()): UploadRecords {
  const had = records[path];
  const next = { ...records, [path]: { id, sent: had?.id === id ? Math.max(had.sent, sent) : sent, at: now } };
  return Object.fromEntries(Object.entries(next).sort(([, a], [, b]) => b.at - a.at).slice(0, MAX_RECORDS));
}
