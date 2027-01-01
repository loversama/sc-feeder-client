/**
 * Every ordinary window reopens where it was: monitor, position, size, maximised / full screen, always on
 * top, what it showed, and whether it was open. Rules in shared/window-places.ts; in-game overlays have
 * their own.
 *
 * Saved as things change, so it survives a crash, an update and a Windows shutdown. A window the player
 * closed stays closed; one that was closed because the app is ending comes back.
 */
import { app, ipcMain, screen, BrowserWindow } from 'electron';
import Store from './settings-store';
import * as logger from './logger';
import { BOTH_ONCE, type StartSaved } from '../../shared/window-start';
import { minimumFor, monitorOf, readPlace, resolvePlace, takePlace, type Monitor, type Place, type Rect } from '../../shared/window-places';

const MODULE_NAME = 'WindowPlaces';
export type WindowKey = 'feed' | 'main' | 'telemetry' | 'telemetry2' | 'telemetry3' | 'telemetry4' | 'settings' | 'eventDetails' | 'map' | 'wiki';
type Saved = { place?: Place; open?: boolean; showing?: Record<string, string> };
type File = { version: number; restore: boolean; bothOnce?: number; windows: Partial<Record<WindowKey, Saved>> };

// A damaged file (power cut while saving) must never keep the app from starting: begin with the defaults.
const store = new Store<File>({ name: 'window-places', clearInvalidConfig: true, defaults: { version: 1, restore: true, windows: {} } });

const SAVE_MS = 400;
/** Windows moves windows about by itself right after a monitor comes or goes. */
const SETTLE_MS = 2500;

type Tracked = { win: BrowserWindow; key: WindowKey; min: { width: number; height: number }; displaced: boolean; placed: Rect | null; fromSaved: boolean; byUser: boolean; timer: NodeJS.Timeout | null };
const tracked = new Map<number, Tracked>();
let ending = false;
let settleUntil = 0;
let settleTimer: NodeJS.Timeout | null = null;
let listening = false;

const monitors = (): Monitor[] => {
  const primary = screen.getPrimaryDisplay().id;
  return screen.getAllDisplays().map((d) => ({ id: d.id, label: d.label, bounds: d.bounds, workArea: d.workArea, scaleFactor: d.scaleFactor, primary: d.id === primary }));
};
const tell = (m: Monitor) => `"${m.label || 'unnamed'}" ${m.bounds.width}x${m.bounds.height} at ${m.bounds.x},${m.bounds.y} scale ${m.scaleFactor}`;
const at = (r: Rect) => `${r.width}x${r.height} at ${r.x},${r.y}`;

const read = (key: WindowKey): Saved => {
  const s = store.get('windows')?.[key];
  return s && typeof s === 'object' ? s : {};
};
const write = (key: WindowKey, patch: Saved): void => store.set('windows', { ...store.get('windows'), [key]: { ...read(key), ...patch } });

export const isRestoreOn = (): boolean => store.get('restore') !== false;
export function setRestore(on: boolean): boolean {
  store.set('restore', on === true);
  return isRestoreOn();
}
/** The player opened or closed a window that stays alive when closed (the feed). Ignored while the app ends. */
export function noteOpen(key: WindowKey, open: boolean): void {
  if (!ending && read(key).open !== open) write(key, { open });
}
/** What the start of the app goes by (shared/window-start.ts). */
export const startSaved = (): StartSaved => ({ once: store.get('bothOnce'), restore: store.get('restore'), feed: read('feed').open, main: read('main').open });
/** Both windows were offered once: from now on the player's choice counts. */
export const noteStartDone = (): void => void store.set('bothOnce', BOTH_ONCE);
/** Remember where a window stands now, also when nobody moves it. */
export function keepPlace(win: BrowserWindow): void {
  const t = tracked.get(win.id);
  if (t) save(t);
}
/** It was put where the player had it. */
export const hasSavedPlace = (win: BrowserWindow): boolean => tracked.get(win.id)?.fromSaved === true;

/** What it showed no longer exists: do not try again at the next start. */
export const forgetOpen = (key: WindowKey): void => write(key, { open: false });
export const wasOpen = (key: WindowKey): boolean => isRestoreOn() && read(key).open === true;
export const shownIn = (key: WindowKey): Record<string, string> => read(key).showing ?? {};
/** What the window shows (section, player, event id). Never content: ids and names of places in the app only. */
export const noteShowing = (key: WindowKey, showing: Record<string, string>): void => {
  if (JSON.stringify(read(key).showing) !== JSON.stringify(showing)) write(key, { showing });
};

/** Bounds kept by earlier versions, as a first place. */
function fromOldBounds(old: Rect | undefined): Place | null {
  if (!old || ![old.x, old.y, old.width, old.height].every(Number.isFinite)) return null;
  return takePlace(old, { maximized: false, fullScreen: false, onTop: false }, monitors());
}

function putAt(t: Tracked, r: Rect): void {
  t.placed = r;
  t.byUser = false;
  t.win.setBounds(r);
  // Crossing to a monitor with another scale, Windows sizes the window for the one it came from: say it twice.
  const now = t.win.getBounds();
  if (Math.abs(now.width - r.width) > 1 || Math.abs(now.height - r.height) > 1 || Math.abs(now.x - r.x) > 1 || Math.abs(now.y - r.y) > 1) t.win.setBounds(r);
  t.placed = t.win.getBounds();
}

/**
 * Put a new, still hidden window in its place and keep track of it. Returns the function that shows it:
 * call that instead of `win.show()`, so a maximised window never appears small first.
 */
export function trackWindow(win: BrowserWindow, key: WindowKey, o: { min?: { width: number; height: number }; oldBounds?: Rect } = {}): () => void {
  listen();
  const t: Tracked = { win, key, min: o.min ?? { width: 200, height: 150 }, displaced: false, placed: null, fromSaved: false, byUser: false, timer: null };
  tracked.set(win.id, t);
  keepMinimumSize(win, t.min);
  const id = win.id;
  const place = isRestoreOn() ? (readPlace(read(key).place) ?? fromOldBounds(o.oldBounds)) : null;
  t.fromSaved = !!place;
  if (place) {
    const r = resolvePlace(place, monitors(), t.min);
    t.displaced = r.displaced;
    putAt(t, r.bounds);
    if (place.onTop) win.setAlwaysOnTop(true);
    logger.info(MODULE_NAME, `${key}: ${at(r.bounds)} on ${tell(r.monitor)} (${r.why})${place.maximized ? ', maximised' : ''}${place.fullScreen ? ', full screen' : ''}`);
  } else logger.info(MODULE_NAME, `${key}: no saved place, using the default`);

  const changed = () => {
    if (t.timer) clearTimeout(t.timer);
    t.timer = setTimeout(() => save(t), SAVE_MS);
  };
  const user = () => (t.byUser = true);
  win.on('will-move', user);
  win.on('will-resize', user);
  for (const e of ['move', 'resize', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'always-on-top-changed'] as const) win.on(e as 'move', changed);
  // Windows is shutting down or signing out: the windows are about to be closed for us.
  for (const e of ['query-session-end', 'session-end']) win.on(e as 'move', () => void (ending = true));
  // Moved and closed at once: save now, while the window can still be asked.
  win.on('close', () => {
    if (!t.timer) return;
    clearTimeout(t.timer);
    save(t);
  });
  win.on('closed', () => {
    if (t.timer) clearTimeout(t.timer);
    tracked.delete(id);
    // Every way the app ends announces itself first (before-quit, update, Windows signing out).
    if (!ending && ![...tracked.values()].some((x) => x.key === key)) write(key, { open: false });
  });

  return () => {
    if (win.isDestroyed()) return;
    write(key, { open: true });
    if (place?.maximized) win.maximize();
    win.show();
    if (place?.fullScreen) win.setFullScreen(true);
  };
}

function save(t: Tracked): void {
  t.timer = null;
  const { win } = t;
  if (win.isDestroyed() || win.isMinimized() || !win.isVisible()) return;
  const ms = monitors();
  const bounds = win.getNormalBounds();
  const own = readPlace(read(t.key).place);
  if (t.displaced || (own && resolvePlace(own, ms, t.min).displaced)) {
    // Its monitor is away. Windows put it here, or we did: that is not a choice. Moving it by hand is.
    const here = t.placed && Math.abs(bounds.x - t.placed.x) <= 2 && Math.abs(bounds.y - t.placed.y) <= 2 && Math.abs(bounds.width - t.placed.width) <= 2 && Math.abs(bounds.height - t.placed.height) <= 2;
    const byHand = process.platform === 'linux' ? Date.now() > settleUntil && !here : t.byUser;
    if (!byHand) {
      t.displaced = true;
      return;
    }
    t.displaced = false;
  } else if (Date.now() < settleUntil && !t.byUser) return;
  const filled = win.isMaximized() || win.isFullScreen();
  write(t.key, { place: takePlace(bounds, { maximized: win.isMaximized(), fullScreen: win.isFullScreen(), onTop: win.isAlwaysOnTop() }, ms, filled ? monitorOf(win.getBounds(), ms) : undefined) });
}

/** A monitor came, went or changed. Wait until Windows has finished, then put things right. */
function monitorsChanged(what: string): void {
  settleUntil = Date.now() + SETTLE_MS;
  for (const t of tracked.values()) t.byUser = false;
  if (settleTimer) clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    settleTimer = null;
    const ms = monitors();
    logger.info(MODULE_NAME, `${what}. Now: ${ms.map(tell).join(' | ')}`);
    if (!isRestoreOn()) return;
    for (const t of tracked.values()) {
      const place = readPlace(read(t.key).place);
      if (!place || t.win.isDestroyed() || t.byUser) continue;
      const r = resolvePlace(place, ms, t.min);
      const was = t.displaced;
      t.displaced = r.displaced;
      if (r.displaced) {
        // Leave it where Windows put it if it can be used there.
        const fits = resolvePlace(takePlace(t.win.getNormalBounds(), { maximized: false, fullScreen: false, onTop: false }, ms), ms, t.min);
        if (fits.bounds.x !== t.win.getNormalBounds().x || fits.bounds.y !== t.win.getNormalBounds().y) putAt(t, fits.bounds);
        else t.placed = t.win.getNormalBounds();
        logger.info(MODULE_NAME, `${t.key}: kept on ${tell(monitorOf(t.win.getBounds(), ms))} until its own monitor is back`);
        continue;
      }
      const b = t.win.getNormalBounds();
      if (!was && Math.abs(b.x - r.bounds.x) <= 2 && Math.abs(b.y - r.bounds.y) <= 2 && Math.abs(b.width - r.bounds.width) <= 2) continue;
      const filled = t.win.isMaximized();
      if (filled) t.win.unmaximize();
      putAt(t, r.bounds);
      if (place.maximized || filled) t.win.maximize();
      logger.info(MODULE_NAME, `${t.key}: back to ${at(r.bounds)} on ${tell(r.monitor)} (${r.why})`);
    }
  }, SETTLE_MS);
}

/*
 * The title bar library sets the smallest size of every window itself: first to the size it opened with, then to
 * 400x270 when its page loads. Each window's own is put back after the second: the library's handler is set up
 * at start, ours with the first window.
 */
const smallest = new WeakMap<BrowserWindow, { width: number; height: number }>();
let holding = false;

export function keepMinimumSize(win: BrowserWindow, min: { width: number; height: number }): void {
  smallest.set(win, min);
  if (holding) return;
  holding = true;
  ipcMain.on('window-set-minimumSize', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    const own = w && smallest.get(w);
    if (!w || !own) return;
    const least = minimumFor(own, screen.getDisplayMatching(w.getBounds()).workAreaSize);
    w.setMinimumSize(least.width, least.height);
  });
}

function listen(): void {
  if (listening) return;
  listening = true;
  screen.on('display-added', () => monitorsChanged('A monitor was connected'));
  screen.on('display-removed', () => monitorsChanged('A monitor was disconnected'));
  screen.on('display-metrics-changed', (_e, _d, changed) => changed.some((c) => c !== 'workArea') && monitorsChanged(`A monitor changed (${changed.join(', ')})`));
  app.on('before-quit', () => (ending = true));
}

/** The app is about to close its windows (update, restart). */
export const noteEnding = (): void => void (ending = true);
/** It did not end after all (an update that would not install). */
export const noteStaying = (): void => void (ending = false);

/** Forget every place and gather what is open on the main monitor, in case something went wrong. */
export function resetWindowPlaces(): void {
  store.set('windows', Object.fromEntries(Object.entries(store.get('windows') ?? {}).map(([k, v]) => [k, { open: v?.open, showing: v?.showing }])) as any);
  const area = (monitors().find((m) => m.primary) ?? monitors()[0]).workArea;
  let i = 0;
  for (const t of tracked.values()) {
    if (t.win.isDestroyed()) continue;
    if (t.win.isFullScreen()) t.win.setFullScreen(false);
    if (t.win.isMaximized()) t.win.unmaximize();
    const b = t.win.getNormalBounds();
    const width = Math.min(b.width, area.width - 80);
    const height = Math.min(b.height, area.height - 80);
    t.displaced = false;
    putAt(t, { width, height, x: area.x + Math.round((area.width - width) / 2) + i * 32, y: area.y + Math.round((area.height - height) / 2) + i * 32 });
    i++;
  }
  logger.info(MODULE_NAME, 'Window positions were reset');
}
