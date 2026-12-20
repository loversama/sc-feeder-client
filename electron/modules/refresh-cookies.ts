/**
 * The app is the only holder of the player's refresh token. Versions up to 0.3.13 (and some older window code until
 * 0.3.20) also put it in web sessions as a refresh_token cookie, where a page could spend it and so sign the app out.
 * At start and after each sign-in, remove that cookie from every web session the app has, when it is the player's own.
 * A cookie of another account (somebody signed in on the website itself) is left alone. Never logs a value.
 */
import { session, type Cookie, type Session } from 'electron';
import * as logger from './logger';
import { playersRefreshCookies } from './login-keeper';

const MODULE_NAME = 'RefreshCookies';

/** Every web session any module of the app has used (main-view.ts, window-manager.ts, the WebContentsView managers). */
export const WEB_PARTITIONS = [
  'persist:attached-webcontent',
  'persist:logmonitorweb',
  'persist:authenticated-webcontent',
  'persist:webcontents-auth',
  'persist:enhanced-webcontent',
  'persist:embedded-webcontent',
] as const;


const cookieUrl = (c: Cookie) => `${c.secure ? 'https' : 'http'}://${(c.domain ?? '').replace(/^\./, '')}${c.path ?? '/'}`;

/** Remove the player's refresh_token cookies from one session; returns how many went. */
export async function dropFrom(ses: Session, me: string | null): Promise<number> {
  if (!me) return 0;
  let dropped = 0;
  for (const c of playersRefreshCookies(await ses.cookies.get({ name: 'refresh_token' }), me)) {
    await ses.cookies.remove(cookieUrl(c), c.name).then(() => dropped++, () => {});
  }
  return dropped;
}

/** Every web session, and the default one. `me` is the player's user id (the owner of the app's refresh token). */
export async function sweepRefreshCookies(me: string | null): Promise<void> {
  if (!me) return;
  const sessions: Array<[string, Session]> = [['default', session.defaultSession], ...WEB_PARTITIONS.map((p) => [p, session.fromPartition(p)] as [string, Session])];
  for (const [name, ses] of sessions) {
    const n = await dropFrom(ses, me).catch(() => 0);
    if (n) logger.info(MODULE_NAME, `Removed ${n} old sign-in cookie(s) from ${name}`);
  }
}
