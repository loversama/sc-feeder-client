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
