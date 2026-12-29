/** Keeping the open Spending page up to date. Pure (no Electron, no DOM of its own), so it is unit-tested. */
import type { MoneyEntry } from './spending';

/** The event types the Spending page is made from (electron/modules/spending.ts). */
export const MONEY_EVENT_TYPES: readonly string[] = ['shop_transaction', 'funds_transfer', 'mission_complete', 'hangar'];

/** A safety net only: changes are told as they happen. */
export const SLOW_POLL_MS = 60_000;

/** Ledger lines that are new, or whose amount changed (the per-day lines), since the last load. */
export function freshRows(before: readonly MoneyEntry[], after: readonly MoneyEntry[]): Set<string> {
  const had = new Map(before.map((e) => [e.id, e.amount]));
  return new Set(after.filter((e) => had.get(e.id) !== e.amount).map((e) => e.id));
}

/** ms from `now` to just after the next local midnight: "Today" and the chart move on then. */
export function msToMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000;
}

export type FollowDeps = {
  load: () => Promise<unknown>;
  /** Tell the main process whether this window shows the page (it sends changes only then). */
  watch: (on: boolean) => void;
  onChanged: (cb: () => void) => () => void;
  doc: { readonly hidden: boolean; addEventListener(t: 'visibilitychange', cb: () => void): void; removeEventListener(t: 'visibilitychange', cb: () => void): void };
  now?: () => Date;
};

/**
 * Loads now, on every change the main process tells, at midnight, when the window becomes visible again and
 * every minute. Never two loads at once: a change during one gets another load after it. Returns "stop".
 */
export function followSpending({ load, watch, onChanged, doc, now = () => new Date() }: FollowDeps): () => void {
  let busy = false;
  let again = false;
  let stopped = false;
  const run = async () => {
    if (busy) {
      again = true;
      return;
    }
    busy = true;
    do {
      again = false;
      await load();
    } while (again && !stopped);
    busy = false;
  };
  const off = onChanged(() => void run());
  let midnight: ReturnType<typeof setTimeout>;
  const armMidnight = () => {
    clearTimeout(midnight);
    midnight = setTimeout(() => {
      void run();
      armMidnight();
    }, msToMidnight(now()));
  };
  const poll = setInterval(() => {
    if (!doc.hidden) void run();
  }, SLOW_POLL_MS);
  const seen = () => {
    watch(!doc.hidden);
    if (doc.hidden) return;
    armMidnight(); // the PC may have slept: the old timer would be late
    void run();
  };
  doc.addEventListener('visibilitychange', seen);
  watch(!doc.hidden);
  armMidnight();
  void run();
  return () => {
    stopped = true;
    off();
    watch(false);
    doc.removeEventListener('visibilitychange', seen);
    clearInterval(poll);
    clearTimeout(midnight);
  };
}
