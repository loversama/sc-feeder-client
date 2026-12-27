/**
 * The two windows of the app, the feed and the big window: which open at start, and what the tray icon or a
 * second start brings forward. Rules in shared/window-start.ts.
 */
import * as logger from './logger';
import { openMainView } from './main-view';
import { openTelemetry, savedPerson } from './telemetry/page-ipc';
import { getMainWindow, getWebContentWindow, showFeed } from './window-manager';
import { noteStartDone, shownIn, startSaved } from './window-places';
import { reopenWindows } from './window-reopen';
import { feedMayBeInFront, openWindows, startWindows, type Windows } from '../../shared/window-start';
import { isMainSection, safeSitePath } from '../../shared/main-view';

const MODULE_NAME = 'AppWindows';

/** Decided at start, before anything writes; kept while the app waits in the tray. */
let waiting: Windows | null = null;
let started = false;

function openBig(): void {
  const s = shownIn('main');
  // Never opened: Telemetry, which the app draws itself and which asks nobody to sign in.
  if (!s.section || s.section === 'telemetry') openTelemetry(savedPerson('main'));
  else openMainView(isMainSection(s.section) ? s.section : 'telemetry', { path: safeSitePath(s.path) ?? undefined, restored: true });
}

/** The big window after the feed, which keeps the focus. */
function bigBehind(): void {
  openBig();
  const big = getWebContentWindow();
  const feed = getMainWindow();
  if (!big || !feed) return;
  const back = () => setImmediate(() => {
    if (!feed.isDestroyed() && !big.isDestroyed() && feed.isVisible() && feedMayBeInFront(feed.getBounds(), big.getBounds())) feed.focus();
  });
  if (big.isVisible()) back();
  else big.once('show', back);
}

/** `then` runs once the first window is up, so that it costs the feed no time. */
function open(w: Windows, then?: () => void): void {
  logger.info(MODULE_NAME, `Opening ${w.feed && w.main ? 'both windows' : w.feed ? 'the feed window' : 'the big window'}`);
  const rest = () => {
    if (w.main) bigBehind();
    then?.();
  };
  if (w.feed) showFeed(rest);
  else rest();
}

/** At the app's start. `hidden`: started with Windows, nothing pops up until the player asks for it. */
export function startAppWindows(hidden: boolean): void {
  waiting = startWindows(startSaved());
  if (!hidden) bringAppWindows();
}

/** The tray icon, a second start of the app, the dock. */
export function bringAppWindows(): void {
  if (!getMainWindow()) return; // still signing in: that window is all there is
  if (!started) {
    if (!waiting) return;
    started = true;
    open(waiting, () => {
      noteStartDone();
      reopenWindows();
    });
    return;
  }
  const now = startSaved();
  open(openWindows(now.feed, now.main));
}
