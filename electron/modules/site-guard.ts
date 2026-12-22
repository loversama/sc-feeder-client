/**
 * Keeps every window and view of the app on our own pages (shared/site-scope.ts), whichever module made it:
 * other links open in the player's browser. Also answers "may this page have the sign-in?" for IPC.
 */
import { app, shell, type IpcMainEvent, type IpcMainInvokeEvent, type Session, type WebContents } from 'electron';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import * as logger from './logger';
import { isAppPage, isSiteUrl, isWebLink, mayCarrySignIn } from '../../shared/site-scope';

const MODULE_NAME = 'SiteGuard';

/** Only an unpackaged app started for development talks to local servers. */
const dev = () => !app.isPackaged && process.env.NODE_ENV === 'development';
const appRoot = () => pathToFileURL(path.join(app.getAppPath(), 'dist')).href;
const devServer = () => (app.isPackaged ? null : process.env['VITE_DEV_SERVER_URL'] || null);

/** The site the app opens. An unpackaged run may point it at a stand-in (VOIDLOG_WEB_URL). */
export const siteUrl = (): string => {
  if (!app.isPackaged && process.env.VOIDLOG_WEB_URL) return process.env.VOIDLOG_WEB_URL.replace(/\/$/, '');
  return dev() ? 'http://localhost:3001' : 'https://voidlog.gg';
};
const isStandIn = (url: string) => !app.isPackaged && !!process.env.VOIDLOG_WEB_URL && origin(url) === origin(siteUrl());

export const isSite = (url: string) => isSiteUrl(url, dev()) || isStandIn(url);
/** Exactly the website's Map page: the one page that may see the player's own position. */
export const isMapPage = (url: string) => isSite(url) && new URL(url).pathname === '/map';
export const signInAllowedFor = (url: string) => mayCarrySignIn(url, dev()) || isStandIn(url);
const isOwnPage = (url: string) => isAppPage(url, appRoot(), devServer());
function origin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'an unreadable address';
  }
}

let lastOpened = { url: '', at: 0 };

/** Open in the player's browser; anything that is not a web link is ignored. */
export function openInBrowser(url: string): void {
  if (!isWebLink(url)) return;
  // The site's checkout tries a pop-up and, when refused, goes to the same address itself: one tab is enough.
  if (url === lastOpened.url && Date.now() - lastOpened.at < 2000) return;
  lastOpened = { url, at: Date.now() };
  shell.openExternal(url).catch((err) => logger.warn(MODULE_NAME, `Could not open the browser: ${err}`));
}

/** May this page read or change the sign-in? Top frame only, showing the website or one of our pages. */
export function senderMayHaveSignIn(e: IpcMainEvent | IpcMainInvokeEvent): boolean {
  const f = e.senderFrame;
  const ok = !!f && f.parent === null && (isOwnPage(f.url) || isSite(f.url));
  if (!ok) logger.warn(MODULE_NAME, `Sign-in request refused (${f ? origin(f.url) : 'no frame'})`);
  return ok;
}

/** Is the sender the top frame of the website or one of our own pages? (Public data only; no log line.) */
export const senderIsOursOrSite = (e: IpcMainEvent | IpcMainInvokeEvent): boolean => {
  const f = e.senderFrame;
  return !!f && f.parent === null && (isOwnPage(f.url) || isSite(f.url));
};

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

/**
 * The website view gets no camera, microphone, location, notifications and so on. Copy buttons and full
 * screen keep working, for the website itself only.
 */
export function limitPermissions(ses: Session): void {
  const allowed = new Set(['clipboard-sanitized-write', 'fullscreen']);
  ses.setPermissionRequestHandler((_wc, permission, done, details) => done(allowed.has(permission) && isSite(details.requestingUrl)));
  ses.setPermissionCheckHandler((_wc, permission, from) => allowed.has(permission) && isSite(from));
}

/**
 * Frames of other sites may load inside a page (the checkout is one): they have no preload, so no way to
 * ask for the sign-in, and a frame that tries to move the whole page is stopped like any link.
 */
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
  app.on('web-contents-created', (_e, wc) => {
    guard(wc);
    // A preload that does not load leaves a page that looks fine and does nothing.
    wc.on('preload-error', (_ev, file, err) => logger.error(MODULE_NAME, `Preload ${path.basename(file)} failed: ${err?.message ?? err}`));
  });
}
