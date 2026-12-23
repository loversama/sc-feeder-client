/**
 * The search dropdown of the big window: a see-through view of its own that lies over the content, so it hangs the
 * same over every page, the website included, which stays on screen behind it. The keyboard stays in the window's
 * search field: what is typed there is told to the dropdown, which asks, draws and says which page was picked.
 */
import { app, BrowserWindow, ipcMain, WebContentsView } from 'electron';
import path from 'node:path';
import * as logger from './logger';
import { getPreloadPath } from './window-manager';
import { safeSitePath } from '../../shared/main-view';

const MODULE_NAME = 'SearchDrop';
/** The page draws a panel up to 1080 wide with 8 px of its own room around it. */
const WIDTH = 1096;

let win: BrowserWindow | null = null;
let view: WebContentsView | null = null;
let ready = false;
/** The text the dropdown is open for; '' = closed. */
let text = '';
/** How tall the panel wants to be, as its page says. */
let height = 0;
let top: () => number = () => 56;

const contents = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);
const tell = (channel: string, value?: unknown) => ready && contents()?.send(channel, value);

export function layoutSearchDrop(): void {
  if (!win || win.isDestroyed() || !contents()) return;
  const { width, height: all } = win.getContentBounds();
  const w = Math.min(WIDTH, width);
  const y = top();
  // While open it stays visible even before it has a height: a hidden page is not laid out and could not say one.
  view!.setBounds({ x: width - w, y, width: w, height: Math.max(1, Math.min(height, all - y)) });
  view!.setVisible(!!text);
}

function ensure(w: BrowserWindow): void {
  if (win === w && contents()) return;
  drop();
  win = w;
  view = new WebContentsView({
    // Loading its page must not take the keyboard from the field that asked for it.
    webPreferences: { nodeIntegration: false, contextIsolation: true, spellcheck: false, devTools: !app.isPackaged, preload: getPreloadPath('preload.mjs'), focusOnNavigation: false },
  });
  view.setBackgroundColor('#00000000');
  view.setVisible(false);
  w.contentView.addChildView(view);
  w.on('resize', layoutSearchDrop);
  w.once('closed', () => win === w && drop());
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const loading = dev ? view.webContents.loadURL(`${dev}/search-drop.html`) : view.webContents.loadFile(path.join(__dirname, '..', 'dist', 'search-drop.html'));
  loading.catch((err) => logger.error(MODULE_NAME, 'The search dropdown did not load:', err));
}

function drop(): void {
  if (win && !win.isDestroyed()) {
    win.removeListener('resize', layoutSearchDrop);
    if (contents()) win.contentView.removeChildView(view!);
  }
  contents()?.close();
  view = null;
  win = null;
  ready = false;
  text = '';
  height = 0;
}

/** Above whatever view was added after it (the website view is made anew after a sign-in change). */
function raise(): void {
  if (win && !win.isDestroyed() && contents()) win.contentView.addChildView(view!);
}

/** Closed; the field keeps its text, and a click into it opens the dropdown again. */
export function hideSearchDrop(): void {
  if (!text) return;
  text = '';
  height = 0;
  tell('search-drop:text', '');
  layoutSearchDrop();
}

/** Somewhere else was opened: the dropdown goes and the field is emptied. */
export function clearSearchDrop(): void {
  hideSearchDrop();
  if (win && !win.isDestroyed()) win.webContents.send('search-drop:cleared');
}

export function registerSearchDropIpc(d: { window: () => BrowserWindow | null; top: () => number; open: (path: string) => void }): void {
  top = d.top;
  const fromWindow = (e: { sender: Electron.WebContents }) => {
    const w = d.window();
    return !!w && !w.isDestroyed() && e.sender.id === w.webContents.id;
  };
  const fromDrop = (e: { sender: Electron.WebContents }) => !!contents() && e.sender.id === contents()!.id;
  /** The search field: focused or typed in. */
  ipcMain.on('search-drop:field', (e, value: unknown) => {
    if (!fromWindow(e)) return;
    ensure(d.window()!);
    // Also on a click with the website holding the keyboard, which on Windows does not always move it.
    e.sender.focus();
    const next = typeof value === 'string' ? value.slice(0, 60) : '';
    if (!next.trim()) return hideSearchDrop();
    text = next;
    raise();
    tell('search-drop:text', text);
    layoutSearchDrop();
  });
  ipcMain.on('search-drop:key', (e, key: unknown) => {
    if (fromWindow(e) && text && (key === 'ArrowUp' || key === 'ArrowDown' || key === 'Enter')) tell('search-drop:key', key);
  });
  ipcMain.on('search-drop:close', (e) => fromWindow(e) && hideSearchDrop());
  ipcMain.on('search-drop:ready', (e) => {
    if (!fromDrop(e)) return;
    ready = true;
    tell('search-drop:text', text);
  });
  ipcMain.on('search-drop:size', (e, h: unknown) => {
    if (!fromDrop(e) || typeof h !== 'number' || !(h >= 0 && h < 20_000)) return;
    height = Math.ceil(h);
    layoutSearchDrop();
  });
  /** A click into the dropdown takes the keyboard: hand it back to the field. */
  ipcMain.on('search-drop:refocus', (e) => fromDrop(e) && win?.webContents.focus());
  ipcMain.on('search-drop:pick', (e, value: unknown) => {
    const page = safeSitePath(value);
    if (!fromDrop(e) || !page) return;
    clearSearchDrop();
    win?.webContents.focus();
    d.open(page);
  });
}
