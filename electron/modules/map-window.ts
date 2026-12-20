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
import * as logger from './logger';
import { addSiteView, mainViewPath, sendAuthTo, siteAddress, siteViewPreferences, SITE_CSS } from './main-view';
import { isMapPage, isSite, senderIsOwnPage } from './site-guard';
import { noteShowing, shownIn, trackWindow } from './window-places';
import { getIconPath, getWebContentWindow } from './window-manager';
import { mapPathOrDefault } from '../../shared/map-window';

const MODULE_NAME = 'MapWindow';
/** Height of the window's own bar (drag area and the window buttons). */
const BAR = 36;
const MIN = { width: 480, height: 360 };

let win: BrowserWindow | null = null;
let view: WebContentsView | null = null;
let retry: NodeJS.Timeout | undefined;

const BAR_PAGE = `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
html,body{margin:0;height:100%;background:#131317;color:#ececf1;font:600 13px Inter,'Segoe UI',system-ui,sans-serif;overflow:hidden}
div{height:${BAR}px;display:flex;align-items:center;gap:8px;padding:0 14px;box-sizing:border-box;border-bottom:1px solid rgba(255,255,255,.1);-webkit-app-region:drag;user-select:none}
b{font-size:10.5px;letter-spacing:.16em;text-transform:uppercase;color:#a1a1ae}
</style></head><body><div><b>VOIDLOG.GG</b><span>Map</span></div></body></html>`;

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
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#131317', symbolColor: '#ececf1', height: BAR },
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, devTools: !app.isPackaged, spellcheck: false },
  });
  win = w;
  const show = trackWindow(w, 'map', { min: MIN });
  void w.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(BAR_PAGE)}`);

  const v = new WebContentsView({ webPreferences: siteViewPreferences() });
  view = v;
  v.setBackgroundColor('#0b0b0e');
  w.contentView.addChildView(v);
  addSiteView(v.webContents);
  layout();
  w.on('resize', layout);

  const wc = v.webContents;
  wc.on('dom-ready', () => {
    void wc.insertCSS(SITE_CSS).catch(() => {});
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

export function registerMapWindowIpc(): void {
  /** From the main window's Map section: pop the map out. */
  ipcMain.handle('map-window:open', (e) => (senderIsOwnPage(e) ? openMapWindow() : false));
  ipcMain.handle('map-window:state', () => ({ open: !!win && !win.isDestroyed() }));
}
