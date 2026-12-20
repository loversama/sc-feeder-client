/**
 * The website views (the main window's, the Map pop-out's) are told when their window is in the background: not
 * the focused window, or minimised, or hidden. Chromium only slows a page down when it is hidden; a window left
 * open behind the game, or on a second monitor, keeps animating at full rate. While in the background the page's
 * CSS animations are paused (BACKGROUND_CSS, inserted with the site CSS) and the page gets a 'voidlog:background'
 * event (webcontents-view-preload.ts), so its own drawing code can slow down too. Live data keeps coming.
 */
import type { BrowserWindow, WebContents } from 'electron';

export const BACKGROUND_CSS = `
  html[data-voidlog-background] *, html[data-voidlog-background] *::before, html[data-voidlog-background] *::after { animation-play-state: paused !important; }
`;

const tellers = new WeakMap<BrowserWindow, (force: boolean) => void>();

export const inBackground = (win: BrowserWindow): boolean => win.isDestroyed() || !win.isFocused() || win.isMinimized() || !win.isVisible();

/** Keep the page told while the window exists; `contents` may change (a new view after a sign-in change). */
export function watchBackground(win: BrowserWindow, contents: () => WebContents | null): void {
  let last: boolean | null = null;
  const tell = (force = false) => {
    const wc = contents();
    if (!wc || wc.isDestroyed()) return;
    const now = inBackground(win);
    if (now === last && !force) return;
    last = now;
    wc.send('voidlog:background', now);
  };
  for (const e of ['focus', 'blur', 'minimize', 'restore', 'show', 'hide'] as const) win.on(e as 'focus', () => tell());
  tellers.set(win, tell);
}

/** The view's page is (re)loaded (the mark lives in the page): tell it where it stands. Call from dom-ready. */
export function tellBackgroundNow(win: BrowserWindow | null): void {
  if (win) tellers.get(win)?.(true);
}
