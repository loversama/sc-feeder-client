/**
 * The lines of the current Game.log that say who is in the party, for a VOIDLOG that started after the player
 * joined (socket event `party_snapshot`). Only these kinds of line ever go in. Pure.
 */
export const SNAPSHOT_MAX_LINES = 3000;
export const SNAPSHOT_MAX_LINE = 1000;
/** Serialised size: the socket drops a message of 1 MB. */
export const SNAPSHOT_MAX_BYTES = 800_000;

const LOGIN = '<AccountLoginCharacterStatus_Character>';
const SOCIAL = '<SubscribeToPlayerSocial>';
const MARKER = '<CPartyMarkerComponent RWES>';
const NOTICE = '<SHUDEvent_OnNotification> Added notification';
const NOTICE_END = /" \[\d+\] to queue/;
/** A notification that never closes is not a notification. */
const NOTICE_MAX_PARTS = 8;

type Group = { lines: string[]; keep: boolean };

export function partySnapshot() {
  let groups: Group[] = [];
  let count = 0;
  let open: string[] | null = null;
  const add = (lines: string[], keep = false) => {
    groups.push({ lines: lines.map((l) => l.slice(0, SNAPSHOT_MAX_LINE)), keep });
    count += lines.length;
    // Bounded while reading: the oldest of the others go first.
    if (count > SNAPSHOT_MAX_LINES * 2) trim(SNAPSHOT_MAX_LINES);
  };
  const trim = (maxLines: number, maxBytes = Infinity) => {
    const size = (g: Group) => g.lines.reduce((n, l) => n + Buffer.byteLength(JSON.stringify(l)) + 1, 0);
    let lines = 0;
    let bytes = 0;
    for (const g of groups) if (g.keep) (lines += g.lines.length), (bytes += size(g));
    const kept = new Set<Group>();
    for (let i = groups.length - 1; i >= 0; i--) {
      const g = groups[i];
      if (g.keep) continue;
      lines += g.lines.length;
      bytes += size(g);
      if (lines > maxLines || bytes > maxBytes) break;
      kept.add(g);
    }
    groups = groups.filter((g) => g.keep || kept.has(g));
    count = groups.reduce((n, g) => n + g.lines.length, 0);
  };
  const closeNotice = () => {
    if (open && /party/i.test(open.join('\n'))) add(open);
    open = null;
  };
  return {
    line(line: string): void {
      if (open) {
        open.push(line);
        if (NOTICE_END.test(line)) closeNotice();
        else if (open.length >= NOTICE_MAX_PARTS) open = null;
        return;
      }
      if (line.includes(NOTICE)) {
        open = [line];
        if (NOTICE_END.test(line)) closeNotice();
      } else if (line.includes(LOGIN)) add([line], true);
      else if (line.includes(SOCIAL)) add([line], true);
      else if (line.includes(MARKER)) add([line]);
    },
    /** Oldest first. */
    result(): string[] {
      trim(SNAPSHOT_MAX_LINES, SNAPSHOT_MAX_BYTES - 1000);
      return groups.flatMap((g) => g.lines);
    },
  };
}
