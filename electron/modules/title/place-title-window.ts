/**
 * The window a place's name appears in: the game's whole picture, transparent, click-through, never focused. It is
 * made for one showing and destroyed a moment after it, so nothing runs in between.
 */
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getPartyOverlaySettings, getTelemetrySettings } from '../config-manager';
import { compassArea } from '../location/compass-place';
import { gameWindow } from '../location/game-window';
import { isGameWindow, winKeys } from '../location/win-keys';
import { getPartyOverlayBounds } from '../overlay/party-overlay-window';
import { getOverlayBounds } from '../telemetry/overlay-window';
import { keep, retire } from '../overlay/overlay-close';
import { gameIsInFront, keepRight, type PlaceTitle } from '../../../shared/place-title';

const MODULE_NAME = 'PlaceTitle';
/** A look that never says it is done is closed all the same. */
const LONGEST_MS = 10_000;
const CHECK_MS = 200;
/** After an alarm the window is gone by then, whatever the page is doing. */
const ALARM_GONE_MS = 150;

let win: BrowserWindow | null = null;
let watching: NodeJS.Timeout | null = null;
let alarmed: NodeJS.Timeout | null = null;
let started = 0;
let loaded = false;
/** What the page was last asked to show, and where the game's picture is. */
let shown: { title: PlaceTitle; area: Electron.Rectangle; test: boolean } | null = null;

const send = () => { if (win && !win.isDestroyed() && shown) win.webContents.send('place-title', shown.title, Math.max(keepRight(shown.area, getPartyOverlayBounds()), keepRight(shown.area, getOverlayBounds()))); };

/** An alarm: the name fades out, and the page says when it has. */
export function cancelPlaceTitle(): void {
  if (!win || win.isDestroyed() || !shown) return;
  if (!loaded || !win.isVisible()) return closePlaceTitle();
  win.webContents.send('place-title:cancel');
  alarmed ??= setTimeout(closePlaceTitle, ALARM_GONE_MS);
}

/** The game can be seen and is the window in front. Where Windows cannot be asked, running is all that is known. */
export function gameInFront(now: number): boolean {
  const keys = winKeys();
  return gameIsInFront(!!gameWindow(now)?.hidden, keys ? isGameWindow(keys.foreground()) : null);
}

export function closePlaceTitle(): void {
  if (watching) clearInterval(watching);
  if (alarmed) clearTimeout(alarmed);
  watching = alarmed = null;
  if (win && !win.isDestroyed()) retire(win);
  shown = null;
}

/** Where the game's picture is now, or the chosen screen. */
function picture(now: number): Electron.Rectangle {
  const game = gameWindow(now);
  return compassArea(screen.getAllDisplays(), screen.getPrimaryDisplay(), getPartyOverlaySettings().partyOverlayDisplayId, game && !game.hidden ? screen.screenToDipRect(null, game.area) : null);
}

/** The window, hidden until there is a name for it. */
function createWindow(area: Electron.Rectangle): BrowserWindow {
  const w = new BrowserWindow({
    ...area,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    enableLargerThanScreen: true,
    title: 'VOIDLOG.GG Place',
    webPreferences: {
      preload: getPreloadPath('place-title-preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  win = w;
  loaded = false;
  shown = null;
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  w.setIgnoreMouseEvents(true, { forward: false });
  w.webContents.once('did-finish-load', () => {
    if (w.isDestroyed()) return;
    loaded = true;
    if (shown) present();
  });
  w.on('closed', () => {
    if (win !== w) return;
    closePlaceTitle();
    win = null;
  });
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const load = dev ? w.loadURL(`${dev}/place-title.html`) : w.loadFile(path.join(app.getAppPath(), 'dist', 'place-title.html'));
  load.catch((err) => logger.error(MODULE_NAME, `Failed to load place-title.html: ${err}`));
  return w;
}

function present(): void {
  if (!win || win.isDestroyed() || !shown) return;
  // onto a screen with another scaling the first size is the old screen's
  win.setBounds(shown.area);
  if (!win.isVisible()) {
    win.showInactive();
    // the compass, the route box, the alarms and the party list stay on top of the name
    for (const other of BrowserWindow.getAllWindows()) if (other !== win && !other.isDestroyed() && other.isVisible() && other.isAlwaysOnTop()) other.moveTop();
  }
  send();
}

/** Make the window ahead of a name that must not wait for it: nothing shows and nothing runs in it. */
export function preparePlaceTitle(): void {
  if (!win || win.isDestroyed()) createWindow(picture(Date.now()));
  else keep(win);
}

/** The jump ended with no name to show: the window made for it goes. */
export function discardPlaceTitle(): void {
  if (!shown) closePlaceTitle();
}

/** `test`: the button in Settings, shown whether or not the game is there. */
export function showPlaceTitle(title: PlaceTitle, test = false): void {
  if (alarmed) clearTimeout(alarmed);
  alarmed = null;
  const now = Date.now();
  const area = picture(now);
  if (!win || win.isDestroyed()) createWindow(area);
  else keep(win);
  shown = { title, area, test };
  started = now;
  watching ??= setInterval(() => {
    const at = Date.now();
    if (at - started > LONGEST_MS || (!shown?.test && (!getTelemetrySettings().placeTitle || !gameInFront(at)))) closePlaceTitle();
  }, CHECK_MS);
  if (loaded) present();
}

export function registerPlaceTitleWindow(): void {
  ipcMain.on('place-title:done', (e) => { if (win && !win.isDestroyed() && e.sender === win.webContents) closePlaceTitle(); });
  app.on('before-quit', () => {
    closePlaceTitle();
    if (win && !win.isDestroyed()) win.destroy(); // quitting: nothing waits
  });
}
