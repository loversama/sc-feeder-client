/**
 * One result per object, made the first time it is asked for. A row that gets the very same story as before is not
 * drawn again, so a new event in the feed draws one entry, not all of them.
 */
export function keptPer<T extends object, R>(make: (item: T) => R): (item: T) => R {
  const made = new WeakMap<T, R>();
  return (item) => {
    let result = made.get(item);
    if (result === undefined) made.set(item, (result = make(item)));
    return result;
  };
}
