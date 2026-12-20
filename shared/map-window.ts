/** The Map pop-out window only ever shows a map address: anything else becomes the plain map. */
import { safeSitePath } from './main-view';

export function mapPathOrDefault(p: unknown): string {
  const path = safeSitePath(p);
  return path && path.split('?')[0] === '/map' ? path : '/map';
}
