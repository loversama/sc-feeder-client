/**
 * Tells the windows that show the Spending page that its data changed, after it was written. At most twice a
 * second, once every 2 s when a load is slow (a very long history). Electron-free (a window is anything that can be sent to), so it is unit-tested in test/feed.
 */
export type SpendingWindow = { id: number; isDestroyed(): boolean; send(channel: string): void };

export const SPENDING_GAP_MS = 500;
export const SPENDING_SLOW_GAP_MS = 2000;
export const SLOW_LOAD_MS = 50;
let gap = SPENDING_GAP_MS;

/** How long the last read of the spending data took. */
export function noteSpendingLoad(ms: number): void {
  gap = ms > SLOW_LOAD_MS ? SPENDING_SLOW_GAP_MS : SPENDING_GAP_MS;
}
const windows = new Map<number, SpendingWindow>();
let last = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

function tell(): void {
  timer = null;
  last = Date.now();
  for (const [id, w] of windows) {
    if (w.isDestroyed()) windows.delete(id);
    else w.send('spending-changed');
  }
}

export function watchSpending(w: SpendingWindow, on: boolean): void {
  if (on) windows.set(w.id, w);
  else windows.delete(w.id);
}

/** Something the Spending page shows was written. */
export function spendingChanged(): void {
  if (!windows.size || timer) return;
  const wait = gap - (Date.now() - last);
  if (wait <= 0) tell();
  else timer = setTimeout(tell, wait);
}
