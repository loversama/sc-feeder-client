/**
 * Tells the windows that show the Spending page that its data changed, after it was written. At most twice a
 * second. Electron-free (a window is anything that can be sent to), so it is unit-tested in test/feed.
 */
export type SpendingWindow = { id: number; isDestroyed(): boolean; send(channel: string): void };

export const SPENDING_GAP_MS = 500;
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
  const wait = SPENDING_GAP_MS - (Date.now() - last);
  if (wait <= 0) tell();
  else timer = setTimeout(tell, wait);
}
