/**
 * One result per object, made the first time it is asked for and again when its stamp changes. A row that gets the
 * very same story as before is not drawn again, so a new event in the feed draws one entry, not all of them.
 * Nothing is held for an object that is gone: an event that leaves the list takes its story with it.
 */
export function keptPer<T extends object, R>(make: (item: T) => R, stamp: (item: T) => string): (item: T) => R {
  const made = new WeakMap<T, { stamp: string; result: R }>();
  return (item) => {
    const now = stamp(item);
    const kept = made.get(item);
    if (kept?.stamp === now) return kept.result;
    const result = make(item);
    made.set(item, { stamp: now, result });
    return result;
  };
}
