/** The window of the map over the game, and the MapOverlay that runs it (map-overlay.ts). */
import { BrowserWindow, screen } from 'electron';
import * as logger from '../logger';
import { getGameControlSettings, getPartyOverlaySettings, getTelemetrySettings, setTelemetrySettings } from '../config-manager';
import { isGameRunning } from '../game-state';
import { pickDisplay } from '../overlay/party-overlay-settings';
import { addSiteView, sendAuthTo, siteAddress, siteViewPreferences, SITE_CSS } from '../main-view';
import { isSite } from '../site-guard';
import { getIconPath } from '../window-manager';
import { PICK_KEYS } from '../../../shared/location/keys';
import { mapKeyFor } from '../../../shared/location/map-key';
import { MapOverlay, type OverlayWindow } from './map-overlay';
import { isGameWindow, type WinKeys } from './win-keys';

const MODULE_NAME = 'MapOverlay';
const LOOK_MS = 50;

let win: BrowserWindow | null = null;
let overlay: MapOverlay | null = null;
let timer: NodeJS.Timeout | null = null;

const live = () => (win && !win.isDestroyed() ? win : null);
/** The overlay's page, to recognise who asks. */
export const mapOverlayContents = (): Electron.WebContents | null => live()?.webContents ?? null;
/** The same, only while it is on screen: the player's own position goes nowhere else. */
export const mapOverlayFrame = (): Electron.WebFrameMain | null => (live()?.isVisible() ? win!.webContents.mainFrame : null);

/** Most of the game's screen, in its middle. */
function bounds() {
  const d = pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), getPartyOverlaySettings().partyOverlayDisplayId).bounds;
  const width = Math.round(d.width * 0.7), height = Math.round(d.height * 0.75);
  return { x: d.x + Math.round((d.width - width) / 2), y: d.y + Math.round((d.height - height) / 2), width, height };
}

function create(): OverlayWindow {
  const w = new BrowserWindow({
    ...bounds(),
    show: false,
    frame: false,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    backgroundColor: '#0b0b0e',
    title: 'VOIDLOG.GG Map over the game',
    icon: getIconPath() || undefined,
    webPreferences: siteViewPreferences(),
  });
  win = w;
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const wc = w.webContents;
  addSiteView(wc);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e, url) => !isSite(url) && e.preventDefault());
  let retry: NodeJS.Timeout | undefined;
  const load = () => void siteAddress('/map?overlay=1').then(async (url) => { if (!w.isDestroyed()) await wc.loadURL(url); }).catch(() => {});
  wc.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (!isMain || code === -3) return; // -3: replaced by another navigation
    logger.warn(MODULE_NAME, `The map did not load: ${desc} (${code}); trying again in 5 s`);
    clearTimeout(retry);
    retry = setTimeout(load, 5000);
  });
  wc.on('render-process-gone', () => !w.isDestroyed() && w.destroy());
  wc.on('dom-ready', () => {
    void wc.insertCSS(SITE_CSS).catch(() => {});
    sendAuthTo(wc);
  });
  w.on('closed', () => {
    clearTimeout(retry);
    if (win === w) win = null;
  });
  load();
  return w;
}

/** The keys VOIDLOG already watches or holds: the next step, asking once, the game control buttons. */
function othersKeys(): number[] {
  const s = getTelemetrySettings();
  const held = Object.values(getGameControlSettings().hotkeys).map((a) => PICK_KEYS.find(([, name]) => name.replace(' ', '').toLowerCase() === a.toLowerCase())?.[0] ?? 0);
  return [s.routeNextKey, s.locationFromClipboard ? s.locationAskKey : 0, ...held].filter(Boolean);
}

export function initMapOverlay(keys: WinKeys | null): void {
  if (!keys || timer) return;
  overlay = new MapOverlay({
    running: isGameRunning,
    down: (vk) => keys.down(vk),
    front: () => (live()?.isFocused() ? 'map' : isGameWindow(keys.foreground()) ? 'game' : 'other'),
    fullScreen: () => keys.exclusive?.() ?? false,
    key: () => mapKeyFor(getTelemetrySettings().mapKey, othersKeys()),
    create,
    note: (problem) => { if (getTelemetrySettings().mapKeyProblem !== problem) setTelemetrySettings({ mapKeyProblem: problem }); },
    // for the trial: whether the game really got the keyboard back
    closed: () => setTimeout(() => logger.info(MODULE_NAME, `closed after a click; in front now: ${keys.foreground().exe || 'unknown'}`), 500),
    now: Date.now,
  });
  timer = setInterval(() => overlay?.look(), LOOK_MS);
}

export function stopMapOverlay(): void {
  if (timer) clearInterval(timer);
  timer = null;
  overlay?.stop();
  overlay = null;
}
