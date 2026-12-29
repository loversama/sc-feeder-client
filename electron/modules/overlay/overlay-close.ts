/**
 * An overlay that is switched off: hidden at once, destroyed a moment later. On Linux, a transparent window that is
 * destroyed while a resize is still on its way takes the whole app down, so none is destroyed while it loads or has
 * just been placed. Switched on again in between, the same window is used.
 */
import type { BrowserWindow } from 'electron';

/** Long enough for a resize still under way. */
const SETTLE_MS = 400;
const AGAIN_MS = 100;
/** A page that never finishes loading does not keep its window: gone within a second. */
const LATEST_MS = 800;

const going = new Map<BrowserWindow, NodeJS.Timeout>();

/** Off. Calling it again while the window is on its way out changes nothing. */
export function retire(win: BrowserWindow): void {
  if (win.isDestroyed() || going.has(win)) return;
  if (win.isVisible()) win.hide();
  const latest = Date.now() + LATEST_MS;
  const end = () => {
    if (!win.isDestroyed() && win.webContents.isLoading() && Date.now() < latest) return void going.set(win, setTimeout(end, AGAIN_MS));
    going.delete(win);
    if (!win.isDestroyed()) win.destroy();
  };
  going.set(win, setTimeout(end, SETTLE_MS));
}

/** Wanted again: it stays. To be called before a window that may be retired is used. */
export function keep(win: BrowserWindow): void {
  clearTimeout(going.get(win));
  going.delete(win);
}
