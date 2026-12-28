/**
 * The Map in its own window (a second monitor), like the Telemetry pop-out: one at a time, it remembers its
 * monitor, size and position (window-places, key 'map'), and it reopens at start when it was open.
 *
 * It shows the website's /map in a view that shares the main window's website session (main-view.ts), so
 * the sign-in rules are the same: same cookies, same renewal, cleared and reloaded together when the account
 * changes. The player's own position reaches it only while it shows exactly /map and is on screen
 * (telemetry/own-map.ts asks `mapWindowFrame`).
 */
import { app, BrowserWindow, ipcMain, WebContentsView } from 'electron';
import nodePath from 'node:path';
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main';
import { keepGround } from './theme-ground';
import * as logger from './logger';
import { addSiteView, getSiteContents, mainViewPath, sendAuthTo, siteAddress, siteViewPreferences, SITE_CSS, openFromMap } from './main-view';
import { isMapPage, isSite, senderIsOwnPage } from './site-guard';
import { noteShowing, shownIn, trackWindow } from './window-places';
import { getIconPath, getPreloadPath, getWebContentWindow } from './window-manager';
import { mapPathOrDefault, pathForMain } from '../../shared/map-window';
import { BACKGROUND_CSS, tellBackgroundNow, watchBackground } from './site-background';

const MODULE_NAME = 'MapWindow';
/** Height of the window's own bar (map-window.html: drag area, keep on top, the window buttons), as the main window's. */
const BAR = 56;
const MIN = { width: 480, height: 360 };

let win: BrowserWindow | null = null;
let view: WebContentsView | null = null;
let retry: NodeJS.Timeout | undefined;

/** The pop-out's website frame, when the player's own position may go to it: on screen and at exactly /map. */
export function mapWindowFrame(): Electron.WebFrameMain | null {
  if (!win || win.isDestroyed() || !win.isVisible() || win.isMinimized() || !view || view.webContents.isDestroyed()) return null;
  const f = view.webContents.mainFrame;
  return f && isMapPage(f.url) ? f : null;
}
/** Any frame of the pop-out, on screen or not (to recognise who asks). */
export const mapWindowContents = (): Electron.WebContents | null => (view && !view.webContents.isDestroyed() ? view.webContents : null);

function layout(): void {
  if (!win || win.isDestroyed() || !view) return;
  const { width, height } = win.getContentBounds();
  view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) });
}

async function load(path: string): Promise<void> {
  if (!view || view.webContents.isDestroyed()) return;
  clearTimeout(retry);
  const url = await siteAddress(path);
  view.webContents.loadURL(url).catch(() => {});
}

/** Open (or bring forward) the Map window, at `path` (a /map address) or where the main window's map is. */
export function openMapWindow(path?: string): boolean {
  const wanted = mapPathOrDefault(path ?? mainViewPath());
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.focus();
    if (path) void load(wanted);
    return true;
  }
  const w = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: MIN.width,
    minHeight: MIN.height,
    title: 'VOIDLOG.GG Map',
    icon: getIconPath() || undefined,
    show: false,
    backgroundColor: '#0b0b0e',
    autoHideMenuBar: true,
    frame: false,
    titleBarStyle: 'hidden',
    webPreferences: { preload: getPreloadPath('preload.mjs'), contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged, spellcheck: false },
  });
  win = w;
  keepGround(w, '#0b0b0e');
  const show = trackWindow(w, 'map', { min: MIN });
  // The bar is the app's own page, with the same window buttons as every other window (custom-electron-titlebar).
  attachTitlebarToWindow(w);
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const bar = dev ? w.loadURL(`${dev}/map-window.html`) : w.loadFile(nodePath.join(app.getAppPath(), 'dist', 'map-window.html'));
  bar.catch((err) => logger.error(MODULE_NAME, `Could not load the map window's bar: ${err}`));

  const v = new WebContentsView({ webPreferences: siteViewPreferences() });
  view = v;
  v.setBackgroundColor('#0b0b0e');
  keepGround(v, '#0b0b0e');
  w.contentView.addChildView(v);
  addSiteView(v.webContents);
  layout();
  w.on('resize', layout);
  // On a second monitor while the game is in front: the map's animations pause (site-background.ts).
  watchBackground(w, mapWindowContents);

  const wc = v.webContents;
  wc.on('dom-ready', () => {
    void wc.insertCSS(SITE_CSS + BACKGROUND_CSS).catch(() => {});
    tellBackgroundNow(win);
    sendAuthTo(wc);
  });
  const note = (url: string) => {
    if (!isSite(url)) return;
    const u = new URL(url);
    for (const k of ['source', 'embedded', 'auth']) u.searchParams.delete(k);
    // Only map addresses are kept, so a reopened window is a map again.
    if (u.pathname === '/map') noteShowing('map', { path: u.pathname + u.search });
  };
  wc.on('did-navigate', (_e, url) => note(url));
  wc.on('did-navigate-in-page', (_e, url, isMain) => isMain && note(url));
  wc.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (!isMain || code === -3) return; // -3: replaced by another navigation
    logger.warn(MODULE_NAME, `The map did not load: ${desc} (${code}); trying again in 10 s`);
    clearTimeout(retry);
    retry = setTimeout(() => void load(mapPathOrDefault(shownIn('map').path)), 10_000);
  });
  wc.on('render-process-gone', (_e, d) => d.reason !== 'clean-exit' && void load(mapPathOrDefault(shownIn('map').path)));

  w.once('ready-to-show', show);
  const tell = (open: boolean) => {
    const m = getWebContentWindow();
    if (m && !m.isDestroyed()) m.webContents.send('map-window:changed', open);
  };
  w.on('closed', () => {
    clearTimeout(retry);
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    view = null;
    win = null;
    tell(false);
  });
  void load(wanted);
  tell(true);
  return true;
}

/** The sender is the pop-out window's own website view, top frame, on the VOIDLOG.GG site. */
function isPopoutView(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const f = e.senderFrame;
  return !!view && !view.webContents.isDestroyed() && e.sender === view.webContents && !!f && f.parent === null && isSite(f.url);
}

/** The sender is the main window's own website view, top frame, on the VOIDLOG.GG site. */
function mayPopOut(e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const site = getSiteContents();
  const f = e.senderFrame;
  return !!site && e.sender === site && !!f && f.parent === null && isSite(f.url);
}

export function registerMapWindowIpc(): void {
  /** From the main window's Map section: pop the map out. */
  ipcMain.handle('map-window:open', (e) => (senderIsOwnPage(e) ? openMapWindow() : false));
  /**
   * The website's own pop-out button (window.voidlogMap.popOut, webcontents-view-preload.ts). Only the main window's
   * embedded voidlog.gg view, on the Map page, may ask; the pop-out itself, other pages and other sites never can.
   */
  ipcMain.on('voidlog-map:pop-out-offered', (e) => {
    e.returnValue = mayPopOut(e) ? 'main' : isPopoutView(e) ? 'popout' : false;
  });
  ipcMain.handle('voidlog-map:pop-out', (e) => (mayPopOut(e) && isMapPage(e.senderFrame?.url ?? '') ? openMapWindow() : false));
  /** A link on the pop-out's own page (window.voidlogMap.openInMain). The map in the pop-out is not touched. */
  ipcMain.handle('voidlog-map:open-in-main', (e, asked: unknown) => {
    const path = isPopoutView(e) ? pathForMain(asked) : null;
    return !!path && openFromMap(path);
  });
  ipcMain.handle('map-window:state', () => ({ open: !!win && !win.isDestroyed(), onTop: !!win && !win.isDestroyed() && win.isAlwaysOnTop() }));
  /** From the pop-out's own bar: keep it above other windows (remembered by window-places). */
  ipcMain.handle('map-window:on-top', (e, on: unknown) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !senderIsOwnPage(e)) return false;
    win.setAlwaysOnTop(on === true);
    return win.isAlwaysOnTop();
  });
}
