/**
 * Whether a state is worth sending to an overlay: it says something new, or the last one is `everyMs` old (for what
 * the overlay counts up itself from the time of the message). `ignore` are fields that change with the clock only.
 */
export function createSendGate(ignore: string[], everyMs = Infinity, now: () => number = Date.now) {
  const skip = new Set(ignore);
  let last: string | null = null;
  let at = 0;
  return {
    due(state: unknown): boolean {
      const said = JSON.stringify(state, (k, v) => (skip.has(k) ? undefined : v));
      if (said === last && now() - at < everyMs) return false;
      last = said;
      at = now();
      return true;
    },
    /** A new or newly shown window has none of it. */
    reset(): void {
      last = null;
    },
  };
}
