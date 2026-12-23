/**
 * A board sends one update per person per second. They reach the page together, a few times a second, so it is woken
 * and drawn once for all of them. Nothing that takes something away waits: every other message, and an update that
 * says less than the last one of that person, goes at once, with whatever is waiting ahead of it. So the order never
 * changes and nothing older can arrive after a stop.
 */
export const BUNDLE_MS = 200;

export type WallMessage = [event: string, data: unknown];

/** Everything an update says, as names: a field with a value, a switch that is on. */
function says(v: unknown, at: string, into: Set<string>): Set<string> {
  if (v === null || v === undefined || v === 'unknown' || (Array.isArray(v) && !v.length)) return into;
  into.add(v === true ? `${at}=true` : at);
  if (typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) says(x, `${at}.${k}`, into);
  return into;
}

export function createWallBundle(deliver: (messages: WallMessage[]) => void, after: (fn: () => void, ms: number) => unknown, cancel: (t: unknown) => void) {
  let waiting: WallMessage[] = [];
  let timer: unknown = null;
  /** What each person's last update said, per board. */
  const said = new Map<string, Set<string>>();

  function flush(): void {
    if (timer !== null) cancel(timer);
    timer = null;
    if (!waiting.length) return;
    const out = waiting;
    waiting = [];
    deliver(out);
  }

  /** An update that no longer says something the one before it said. */
  function takesAway(u: any): boolean {
    if (u?.kind !== 'snapshot') return false;
    const who = `${u.scope ?? ''}:${u.tag ?? ''}:${u.userId}`;
    const now = says(u.live, '', new Set());
    const before = said.get(who);
    said.set(who, now);
    return !u.live || (!!before && [...before].some((name) => !now.has(name)));
  }

  return {
    add(event: string, data: unknown): void {
      const stop = event !== 'telemetryBoardUpdate' || takesAway(data);
      waiting.push([event, data]);
      if (stop) flush();
      else timer ??= after(flush, BUNDLE_MS);
    },
    flush,
    /** The connection or the account went: what waited is not delivered. */
    clear(): void {
      if (timer !== null) cancel(timer);
      timer = null;
      waiting = [];
      said.clear();
    },
  };
}
