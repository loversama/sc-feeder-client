/**
 * The website's page about a name in the feed, in one window of its own: made at the first click, used again after
 * that and brought to the front, on the monitor and at the size it had (window-places, key 'wiki'). It is not
 * reopened at start.
 *
 * The page is a view that shares the main window's website session (main-view.ts), so the sign-in is the same.
 * Only paths of `isWikiPage` and `isEventPage` are loaded from outside; inside the page the site guard holds as everywhere.
 */
import { app, BrowserWindow, ipcMain, WebContentsView } from 'electron';
import nodePath from 'node:path';
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main';
import { keepGround } from './theme-ground';
import * as logger from './logger';
import { addSiteView, sendAuthTo, siteAddress, siteViewPreferences, SITE_CSS } from './main-view';
import { isSite, openInBrowser, senderIsOwnPage, siteUrl } from './site-guard';
import { trackWindow } from './window-places';
import { getIconPath, getPreloadPath } from './window-manager';
import { isEventPage, isWikiPage, withoutAppParams } from '../../shared/main-view';

const MODULE_NAME = 'WikiWindow';
/** Height of the window's own bar (wiki-window.html), as the Map window's. */
const BAR = 56;
const MIN = { width: 420, height: 360 };

let win: BrowserWindow | null = null;
let view: WebContentsView | null = null;
/** The page last asked for, until the view has one of its own. */
let wanted = '';
/** The page could not be shown: the bar says so in the view's place. */
let failed = false;
/** The page is on screen: the bar's loading line stops. */
let shown = false;
const tellBar = () => {
  if (win && !win.isDestroyed()) win.webContents.send('wiki-window:failed', failed, shown);
};

/** The view is on screen only with a page in it, so nothing half-drawn or white shows while it loads. */
function showPage(on: boolean, problem = false): void {
  failed = problem;
  shown = on;
  view?.setVisible(on);
  tellBar();
}

function layout(): void {
  if (!win || win.isDestroyed() || !view) return;
  const { width, height } = win.getContentBounds();
  view.setBounds({ x: 0, y: BAR, width, height: Math.max(0, height - BAR) });
}

async function load(path: string): Promise<void> {
  wanted = path;
  const url = await siteAddress(path);
  // a newer click took over while the sign-in cookies were set
  if (wanted !== path || !view || view.webContents.isDestroyed()) return;
  view.webContents.loadURL(url).catch(() => {});
}

/** The address "Open in browser" hands over: the page on screen, without what the app adds to it. */
const browserAddress = (current: string, asked: string) => (isSite(current) ? withoutAppParams(current) : `${siteUrl()}${asked}`);

/** Open (or bring forward) the wiki window at one page of the website. */
export function openWikiWindow(page: string): boolean {
  if (!isWikiPage(page) && !isEventPage(page)) return false;
  if (win && !win.isDestroyed()) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    if (failed) showPage(false);
    void load(page);
    return true;
  }
  const w = new BrowserWindow({
    width: 1100,
    height: 800,
    minWidth: MIN.width,
    minHeight: MIN.height,
    title: 'VOIDLOG.GG Wiki',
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
  const show = trackWindow(w, 'wiki', { min: MIN });
  attachTitlebarToWindow(w);
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const bar = dev ? w.loadURL(`${dev}/wiki-window.html`) : w.loadFile(nodePath.join(app.getAppPath(), 'dist', 'wiki-window.html'));
  bar.catch((err) => logger.error(MODULE_NAME, `Could not load the wiki window's bar: ${err}`));

  const v = new WebContentsView({ webPreferences: siteViewPreferences() });
  view = v;
  v.setBackgroundColor('#0b0b0e');
  keepGround(v, '#0b0b0e');
  w.contentView.addChildView(v);
  addSiteView(v.webContents);
  layout();
  w.on('resize', layout);
  const wc = v.webContents;
  v.setVisible(false);
  failed = false;
  shown = false;
  // the page can be there before the bar listens
  w.webContents.on('did-finish-load', tellBar);
  let bad = false;
  wc.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) bad = false;
  });
  // 5xx: the site, or the proxy in front of it, is down. A 4xx page is the site's own and is shown.
  wc.on('did-navigate', (_e, _url, status) => {
    if (status >= 500) bad = true;
  });
  wc.on('dom-ready', () => {
    void wc
      .insertCSS(SITE_CSS)
      .catch(() => {})
      .then(() => view === v && showPage(!bad, bad));
    sendAuthTo(wc);
  });
  wc.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (!isMain || code === -3) return; // -3: replaced by another navigation
    bad = true;
    logger.warn(MODULE_NAME, `The page did not load: ${desc} (${code})`);
    showPage(false, true);
  });

  w.once('ready-to-show', show);
  w.on('closed', () => {
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    view = null;
    win = null;
  });
  void load(page);
  return true;
}

export function registerWikiWindowIpc(): void {
  ipcMain.handle('wiki-window:retry', (e) => {
    if (!win || win.isDestroyed() || e.sender !== win.webContents || !senderIsOwnPage(e) || !failed) return false;
    showPage(false);
    void load(wanted);
    return true;
  });
  ipcMain.handle('wiki-window:browser', (e) => {
    if (!win || win.isDestroyed() || !view || e.sender !== win.webContents || !senderIsOwnPage(e)) return false;
    const address = browserAddress(view.webContents.getURL(), wanted);
    logger.info(MODULE_NAME, `Open in browser: ${new URL(address).pathname}`);
    openInBrowser(address);
    return true;
  });
}
