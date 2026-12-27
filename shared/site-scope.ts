/**
 * Which addresses are ours. Pure: used by the main process, the preloads and the tests.
 *
 *  - The website may be shown inside the app: https://voidlog.gg and www, nothing else.
 *  - The sign-in may be sent to the website and the API, over https / wss only.
 * Hosts are compared whole. Never use `includes()` on a URL: the text may sit in a path, a query or a
 * longer host name.
 */
const SITE_HOSTS = new Set(['voidlog.gg', 'www.voidlog.gg']);
const API_HOSTS = new Set(['api.voidlog.gg']);
/** The local website and API while developing. Never in a packaged app. */
const DEV_ORIGINS = new Set(['http://localhost:3001', 'http://localhost:5324', 'ws://localhost:5324']);

function parse(url: unknown): URL | null {
  try {
    return new URL(String(url ?? ''));
  } catch {
    return null;
  }
}
const plain = (u: URL) => !u.username && !u.password && u.port === '';
const devOk = (u: URL, dev: boolean) => dev && DEV_ORIGINS.has(`${u.protocol}//${u.host}`);

/** A page of the website. */
export function isSiteUrl(url: unknown, dev = false): boolean {
  const u = parse(url);
  return !!u && ((u.protocol === 'https:' && SITE_HOSTS.has(u.hostname) && plain(u)) || (devOk(u, dev) && u.port === '3001'));
}

/** A request that may carry the player's sign-in. */
export function mayCarrySignIn(url: unknown, dev = false): boolean {
  const u = parse(url);
  if (!u) return false;
  return ((u.protocol === 'https:' || u.protocol === 'wss:') && (SITE_HOSTS.has(u.hostname) || API_HOSTS.has(u.hostname)) && plain(u)) || devOk(u, dev);
}

/** One of the app's own pages: a file below `appRoot` (file:// URL of the app folder) or the dev server. */
export function isAppPage(url: unknown, appRoot: string | null, devServer: string | null = null): boolean {
  const u = parse(url);
  if (!u) return false;
  if (u.protocol === 'file:') {
    const r = parse(appRoot && (appRoot.endsWith('/') ? appRoot : `${appRoot}/`));
    if (!r) return false;
    // Windows paths ignore case. `new URL` has already resolved `..`; an encoded slash must not hide one.
    if (/%2f|%5c/i.test(u.pathname)) return false;
    return u.host === r.host && decodeURIComponent(u.pathname).toLowerCase().startsWith(decodeURIComponent(r.pathname).toLowerCase());
  }
  const d = parse(devServer);
  return !!d && (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === d.origin;
}

/** Safe to hand to the player's browser. */
export const isWebLink = (url: unknown): boolean => {
  const u = parse(url);
  return !!u && (u.protocol === 'https:' || u.protocol === 'http:');
};

/** What the app hands the website on purpose: the sign-in, the section to show, the map bridge and its background. */
export const SITE_CHANNELS: ReadonlySet<string> = new Set([
  'auth-tokens-updated', 'auth-data-updated', 'auth-logout', 'navigation-state-changed', 'navigate-to-section',
  'voidlog-map:frame', 'voidlog:background', 'local3d:changed', 'local3d:built', 'local3d:station-changed',
]);

type Sender = { getURL(): string; send(channel: string, ...args: any[]): void };

/**
 * Any window can be moved on to the website and keeps its preload there. While it shows a web page that is not
 * one of ours, only the website's own channels get through: names, places, log lines and telemetry do not.
 */
export function guardSends(wc: Sender, isOwn: (url: string) => boolean): void {
  const send = wc.send.bind(wc);
  wc.send = (channel, ...args) => {
    const url = SITE_CHANNELS.has(channel) ? '' : wc.getURL();
    if (!/^https?:/i.test(url) || isOwn(url)) send(channel, ...args);
  };
}
