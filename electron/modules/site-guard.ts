/**
 * Keeps every window and view of the app on our own pages (shared/site-scope.ts), whichever module made it:
 * other links open in the player's browser. Also answers "may this page have the sign-in?" for IPC.
 */
import { app, shell, type IpcMainEvent, type IpcMainInvokeEvent, type WebContents } from 'electron';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as logger from './logger';
import { isAppPage, isSiteUrl, isWebLink, mayCarrySignIn } from '../../shared/site-scope';

const MODULE_NAME = 'SiteGuard';

/** Only an unpackaged app started for development talks to local servers. */
const dev = () => !app.isPackaged && process.env.NODE_ENV === 'development';
const appRoot = () => pathToFileURL(path.join(app.getAppPath(), 'dist')).href;
const devServer = () => (app.isPackaged ? null : process.env['VITE_DEV_SERVER_URL'] || null);

export const isSite = (url: string) => isSiteUrl(url, dev());
export const signInAllowedFor = (url: string) => mayCarrySignIn(url, dev());
const isOwnPage = (url: string) => isAppPage(url, appRoot(), devServer());
const origin = (url: string) => {
  try {
    return new URL(url).origin;
  } catch {
    return 'an unreadable address';
  }
};

/** Open in the player's browser; anything that is not a web link is ignored. */
export function openInBrowser(url: string): void {
  if (!isWebLink(url)) return;
  shell.openExternal(url).catch((err) => logger.warn(MODULE_NAME, `Could not open the browser: ${err}`));
}

/** May this page read or change the sign-in? Top frame only, showing the website or one of our pages. */
export function senderMayHaveSignIn(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const f = e.senderFrame;
  const ok = !!f && f.parent === null && (isOwnPage(f.url) || isSite(f.url));
  if (!ok) logger.warn(MODULE_NAME, `Sign-in request refused (${f ? origin(f.url) : 'no frame'})`);
  return ok;
}

/** Same question before sending the sign-in to a page. */
export function pageMayHaveSignIn(wc: WebContents): boolean {
  if (wc.isDestroyed()) return false;
  const url = wc.getURL();
  return isOwnPage(url) || isSite(url);
}

/** Is the caller one of the app's own pages (not the website)? */
export function senderIsOwnPage(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const f = e.senderFrame;
  return !!f && f.parent === null && isOwnPage(f.url);
}

function guard(wc: WebContents): void {
  const stop = (e: Electron.Event, url: string) => {
    if (isSite(url) || isOwnPage(url)) return;
    e.preventDefault();
    logger.info(MODULE_NAME, `Opened in the browser instead: ${origin(url)}`);
    openInBrowser(url);
  };
  wc.on('will-navigate', (e) => e.isMainFrame !== false && stop(e, e.url));
  wc.on('will-redirect', (e) => e.isMainFrame !== false && stop(e, e.url));
  // Windows with their own rule (feed, settings, details) set it after this and keep it.
  wc.setWindowOpenHandler(({ url }) => {
    openInBrowser(url);
    return { action: 'deny' };
  });
  // <webview> tags are not used; one that appears was not put there by us.
  wc.on('will-attach-webview', (e, _prefs, params) => !isSite(params.src ?? '') && e.preventDefault());
}

/** Call once, before the first window. */
export function installSiteGuard(): void {
  app.on('web-contents-created', (_e, wc) => guard(wc));
}
