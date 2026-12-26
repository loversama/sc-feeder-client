/** What a failed build says about why: the gear and the station builder read the helper's words the same way. */

/** The helper saw the game before the app did. */
export const gameRuns = (message: string): boolean => /helper stopped: game running/.test(message);

/**
 * The PC is in the way, not the thing being built: no room, no memory, a file the game's updater holds, a program that
 * is blocked. Null for anything else. Named after what the page says while it waits.
 */
export function inTheWay(message: string): 'disk' | 'memory' | 'update' | 'helper' | null {
  if (/ENOSPC|no space left|os error (28|112)\b/i.test(message)) return 'disk';
  if (/ENOMEM|out of memory|os error (8|14)\b/i.test(message)) return 'memory';
  if (/EBUSY|os error (32|33)\b|used by another process/i.test(message)) return 'update';
  if (/EPERM|EACCES|^spawn |os error 5\b|access is denied/i.test(message)) return 'helper';
  return null;
}

/** How long the next try waits: longer each time in a row, never for good. */
export const PAUSES_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];

export function pauses(now: () => number) {
  let count = 0;
  let until = -Infinity;
  return {
    /** One more in a row: says how many that makes. */
    hit(): number {
      until = now() + PAUSES_MS[Math.min(count, PAUSES_MS.length - 1)];
      return ++count;
    },
    /** It worked, or Try again, a game session or a game update: from the start. */
    clear(): void {
      count = 0;
      until = -Infinity;
    },
    held: (): boolean => now() < until,
    count: (): number => count,
  };
}
