/**
 * The window a place's name appears in: the game's whole picture, transparent, click-through, never focused. It is
 * made for one showing and destroyed after it, so nothing runs in between.
 */
import { app, BrowserWindow, ipcMain, screen } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getPartyOverlaySettings } from '../config-manager';
import { compassArea } from '../location/compass-place';
import { gameWindow } from '../location/game-window';
import { isGameWindow, winKeys } from '../location/win-keys';
import { getPartyOverlayBounds } from '../overlay/party-overlay-window';
import { gameIsInFront, keepRight, type PlaceTitle } from '../../../shared/place-title';

const MODULE_NAME = 'PlaceTitle';
/** A look that never says it is done is closed all the same. */
const LONGEST_MS = 10_000;
const CHECK_MS = 200;

let win: BrowserWindow | null = null;
let watching: NodeJS.Timeout | null = null;
let started = 0;
let loaded = false;
/** What the page was last asked to show, and where the game's picture is. */
let shown: { title: PlaceTitle; area: Electron.Rectangle; test: boolean } | null = null;

const send = () => { if (win && !win.isDestroyed() && shown) win.webContents.send('place-title', shown.title, keepRight(shown.area, getPartyOverlayBounds())); };

/** An alarm: the name fades out, and the page says when it has. */
export function cancelPlaceTitle(): void {
  if (!win || win.isDestroyed()) return;
  if (loaded) win.webContents.send('place-title:cancel');
  else closePlaceTitle();
}

/** The game can be seen and is the window in front. Where Windows cannot be asked, running is all that is known. */
export function gameInFront(now: number): boolean {
  const keys = winKeys();
  return gameIsInFront(!!gameWindow(now)?.hidden, keys ? isGameWindow(keys.foreground()) : null);
}

export function closePlaceTitle(): void {
  if (watching) clearInterval(watching);
  watching = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
  shown = null;
}

/** `test`: the button in Settings, shown whether or not the game is there. */
export function showPlaceTitle(title: PlaceTitle, test = false): void {
  // one still on screen makes way inside the same window
  if (win && !win.isDestroyed() && shown) {
    shown = { ...shown, title, test };
    started = Date.now();
    if (loaded) send();
    return;
  }
  closePlaceTitle();
  const now = Date.now();
  const game = gameWindow(now);
  const area = compassArea(screen.getAllDisplays(), screen.getPrimaryDisplay(), getPartyOverlaySettings().partyOverlayDisplayId, game && !game.hidden ? screen.screenToDipRect(null, game.area) : null);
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
  shown = { title, area, test };
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  w.setIgnoreMouseEvents(true, { forward: false });
  started = Date.now();
  w.webContents.once('did-finish-load', () => {
    if (w.isDestroyed()) return;
    // onto a screen with another scaling the first size is the old screen's
    w.setBounds(area);
    w.showInactive();
    loaded = true;
    send();
    // the compass, the route box, the alarms and the party list stay on top of the name
    for (const other of BrowserWindow.getAllWindows()) if (other !== w && !other.isDestroyed() && other.isVisible() && other.isAlwaysOnTop()) other.moveTop();
  });
  w.on('closed', () => { if (win === w) { win = null; shown = null; } });
  watching = setInterval(() => {
    const at = Date.now();
    if (at - started > LONGEST_MS || (!shown?.test && !gameInFront(at))) closePlaceTitle();
  }, CHECK_MS);
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const load = dev ? w.loadURL(`${dev}/place-title.html`) : w.loadFile(path.join(app.getAppPath(), 'dist', 'place-title.html'));
  load.catch((err) => logger.error(MODULE_NAME, `Failed to load place-title.html: ${err}`));
}

export function registerPlaceTitleWindow(): void {
  ipcMain.on('place-title:done', (e) => { if (win && !win.isDestroyed() && e.sender === win.webContents) closePlaceTitle(); });
  app.on('before-quit', closePlaceTitle);
}
