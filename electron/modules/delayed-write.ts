/**
 * A value that changes often and is saved seldom: kept here, written a few seconds later and on quit (`flush`).
 * What a crash loses must be something that may be lost.
 */
export function delayedWrite<T>(read: () => T, write: (value: T) => void, delayMs = 5000) {
  let next: { value: T } | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (!next) return;
    write(next.value);
    next = null;
  };
  return {
    get: (): T => (next ? next.value : read()),
    set: (value: T): void => {
      next = { value };
      // not pushed back by later values: a log that never pauses is saved too
      timer ??= setTimeout(flush, delayMs);
    },
    flush,
  };
}
