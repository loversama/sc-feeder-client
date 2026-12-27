/** The Map pop-out window only ever shows a map address: anything else becomes the plain map. */
import { safeSitePath } from './main-view';

export function mapPathOrDefault(p: unknown): string {
  const path = safeSitePath(p);
  return path && path.split('?')[0] === '/map' ? path : '/map';
}

/** Signing in happens where it was started. */
const SIGN_IN = /^\/(login|register|login-discord)\/?$/;

/** A page the Map pop-out may hand to the main window: one of ours, not the map itself and not a sign-in. */
export function pathForMain(p: unknown): string | null {
  const path = safeSitePath(p);
  const page = path?.split('?')[0];
  return path && page !== '/map' && !SIGN_IN.test(page!) ? path : null;
}
