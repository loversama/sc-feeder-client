/**
 * How the website inside the app is signed in without holding the login. The site works with the placeholder
 * "session-valid" when it has no token of its own (its stores/auth.ts); the real credentials are put on its requests
 * on the way out, where no page can read them:
 *
 *  - requests to our API get an access token that will not run out on the way;
 *  - the live connection gets the cookie the server checks there (checking does not use it up);
 *  - the site's own renewal is answered by the app (webcontents-view-preload.ts), so it never spends the app's login.
 *
 * Somebody who signed in on the website with another account keeps that account there. Pure except for `deps`.
 */
import { ownerOf } from './login-keeper';

export const PLACEHOLDER = 'session-valid';

export type SiteLoginDeps = {
  /** The app's login, or null when signed out. */
  user: () => string | null;
  refreshToken: () => string | null;
  fresh: () => Promise<string | null>;
};

const cookieOf = (header: string | undefined, name: string): string | null => {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0 && part.slice(0, at).trim() === name) return part.slice(at + 1).trim();
  }
  return null;
};
const key = (h: Record<string, string>, name: string) => Object.keys(h).find((k) => k.toLowerCase() === name.toLowerCase()) ?? name;
/** These speak for themselves: signing in, and renewing a login the site has itself. */
const OWN_AUTH = /\/auth\/(login|register|refresh|logout)\b/;

/** The request's headers with the app's login on them. `url` must already be one that may carry it. */
export async function withLogin(url: string, headers: Record<string, string>, d: SiteLoginDeps): Promise<Record<string, string>> {
  const me = d.user();
  if (!me || url.includes('/_nuxt/')) return headers;
  const auth = key(headers, 'Authorization');
  const cookie = key(headers, 'Cookie');
  const theirs = ownerOf(cookieOf(headers[cookie], 'refresh_token'));
  if (theirs && theirs !== me) return headers;

  if (new URL(url).pathname.includes('/socket.io/')) {
    const token = d.refreshToken();
    if (!token) return headers;
    const others = (headers[cookie] ?? '').split(';').map((c) => c.trim()).filter((c) => c && !c.startsWith('refresh_token='));
    return { ...headers, [cookie]: [...others, `refresh_token=${token}`].join('; ') };
  }
  if (OWN_AUTH.test(new URL(url).pathname)) return headers;
  const given = headers[auth]?.replace(/^Bearer\s+/i, '');
  if (given && given !== PLACEHOLDER && ownerOf(given) !== me) return headers;
  const token = await d.fresh();
  return token ? { ...headers, [auth]: `Bearer ${token}` } : headers;
}

export type SiteAnswer = { status: number; body: unknown } | null;

/** The app's answer to the site's "renew my login"; null = the site has its own login (or none), let it ask the server. */
export async function answerRenewal(siteRefreshCookies: string[], d: SiteLoginDeps): Promise<SiteAnswer> {
  const me = d.user();
  if (!me || siteRefreshCookies.some((c) => { const o = ownerOf(c); return !!o && o !== me; })) return null;
  if (await d.fresh()) return { status: 200, body: { access_token: PLACEHOLDER } };
  return d.refreshToken() ? { status: 503, body: { message: 'The server cannot be reached' } } : { status: 401, body: { message: 'Signed out' } };
}
