/**
 * The one question before 3D is built: a see-through view of the app's own over the whole window, so that it lies
 * the same over the app's pages and over the website. A website page can only ask for it; yes is said in here.
 */
import { app, BrowserWindow, ipcMain, WebContentsView, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import * as logger from './logger';
import { getPreloadPath, getWebContentWindow } from './window-manager';
import { openInBrowser } from './site-guard';

const MODULE_NAME = 'Local3dAsk';
/** The two addresses the question links to, and no others. */
const LINKS = { tos: 'https://robertsspaceindustries.com/en/tos', eula: 'https://robertsspaceindustries.com/en/eula' };

let view: WebContentsView | null = null;
let host: BrowserWindow | null = null;
/** Who asked: the keyboard goes back there. */
let opener: Electron.WebContents | null = null;

function layout(): void {
  if (!view || !host || host.isDestroyed()) return;
  const { width, height } = host.getContentBounds();
  view.setBounds({ x: 0, y: 0, width, height });
}

/** The window that shows this page, itself or in one of its views. */
const windowOf = (wc: Electron.WebContents) =>
  BrowserWindow.getAllWindows().find((w) => w.webContents === wc || w.contentView.children.some((c) => (c as WebContentsView).webContents === wc)) ?? null;

export function closeAsk(): void {
  if (!view) return;
  const [old, was, back] = [view, host, opener];
  [view, host, opener] = [null, null, null];
  if (was && !was.isDestroyed()) {
    was.removeListener('resize', layout);
    was.contentView.removeChildView(old);
  }
  old.webContents.close();
  if (back && !back.isDestroyed()) back.focus();
}

export function openAsk(from: Electron.WebContents | null): void {
  const w = (from && windowOf(from)) || getWebContentWindow();
  if (!w || w.isDestroyed()) return;
  if (view && host === w) return view.webContents.focus();
  closeAsk();
  host = w;
  opener = from;
  view = new WebContentsView({ webPreferences: { nodeIntegration: false, contextIsolation: true, spellcheck: false, devTools: !app.isPackaged, preload: getPreloadPath('preload.mjs') } });
  view.setBackgroundColor('#00000000');
  w.contentView.addChildView(view);
  w.on('resize', layout);
  w.once('closed', () => host === w && closeAsk());
  layout();
  const made = view;
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const loading = dev ? made.webContents.loadURL(`${dev}/local3d-ask.html`) : made.webContents.loadFile(path.join(app.getAppPath(), 'dist', 'local3d-ask.html'));
  loading.then(() => view === made && made.webContents.focus(), (err) => logger.error(MODULE_NAME, 'The 3D question did not load:', err));
}

/** Only the question's own page may answer it. */
export const fromAsk = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => !!view && e.sender === view.webContents;

export function registerAskIpc(d: { yes: () => Promise<void> }): void {
  ipcMain.handle('local3d-ask:yes', async (e) => {
    if (!fromAsk(e)) return;
    await d.yes();
    closeAsk();
  });
  ipcMain.on('local3d-ask:close', (e) => fromAsk(e) && closeAsk());
  ipcMain.on('local3d-ask:link', (e, which: unknown) => {
    if (fromAsk(e) && (which === 'tos' || which === 'eula')) openInBrowser(LINKS[which]);
  });
}
