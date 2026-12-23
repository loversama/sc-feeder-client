/** What the feed's live list holds, and in which order. Pure, so it can be tested. */

/** Rows the live list keeps while the player is at its top. Older ones are still saved and load again on scrolling down. */
export const FEED_LIVE_MAX = 250;
/** Rows asked for again below the last one held, so that none is skipped; the doubles are dropped by id. */
export const FEED_PAGE_OVERLAP = 10;

type Timed = { timestamp: string; id?: string };
const times = new WeakMap<Timed, number>();
/** An event's time, parsed once. */
export function timeOf(e: Timed): number {
  let t = times.get(e);
  if (t === undefined) times.set(e, (t = Date.parse(e.timestamp) || 0));
  return t;
}
/** By when it happened. Equal times go by id, so the order is the same after every start, whatever came in first. */
export const byTime = (a: Timed, b: Timed): number => timeOf(b) - timeOf(a) || (a.id ?? '').localeCompare(b.id ?? '');
export const newestFirst = <T extends Timed>(list: readonly T[]): T[] => [...list].sort(byTime);

/** A row's content, whatever order its fields were written in; empty fields count as absent. */
export function rowSignature(row: unknown): string {
  return JSON.stringify(row, (_key, v) => {
    if (v === null || v === '') return undefined;
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    const kept = Object.keys(v).sort().filter((k) => v[k] !== undefined && v[k] !== null && v[k] !== '');
    return kept.length ? Object.fromEntries(kept.map((k) => [k, v[k]])) : undefined;
  }) ?? '';
}

/**
 * The list after a live event came in. Cut to the newest rows only when nobody can be looking at what goes: the
 * player is at the top of the newest rows, with no search and no filter. Otherwise the list is left alone.
 */
export function trimLive<T extends Timed>(list: T[], view: { atTop: boolean; windowOffset: number; searching: boolean; filtered: boolean }): T[] {
  if (list.length <= FEED_LIVE_MAX || !view.atTop || view.windowOffset > 0 || view.searching || view.filtered) return list;
  return newestFirst(list).slice(0, FEED_LIVE_MAX);
}

/** The next page of older events when the list holds `held` rows below the `skipped` newest ones. */
export function olderPage(skipped: number, held: number, size = 25): { limit: number; offset: number } {
  const offset = Math.max(0, skipped + held - FEED_PAGE_OVERLAP);
  return { limit: size + (skipped + held - offset), offset };
}
