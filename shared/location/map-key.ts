/**
 * The key that opens the map over the game, and what the app does about the map's window from one look to the next.
 * Pure.
 */
import { pickKey } from './keys';

export const DELETE = 0x2e;
const SCROLL_LOCK = 0x91;

/** '' = nothing to say. */
export type MapKeyProblem = '' | 'used' | 'fullscreen';
export const MAP_KEY_NOTES: Record<Exclude<MapKeyProblem, ''>, string> = {
  used: 'VOIDLOG already uses that key, pick another.',
  fullscreen: 'The game was in full screen. The map over the game needs Borderless or Windowed.',
};

/**
 * The key to watch. One that VOIDLOG already uses is not taken; where that is Delete (the default), the map starts
 * with Scroll Lock. Nobody's existing key is changed.
 */
export function mapKeyFor(stored: number, others: readonly number[]): { vk: number; problem: MapKeyProblem } {
  const vk = pickKey(stored);
  if (!vk || !others.includes(vk)) return { vk, problem: '' };
  if (vk === DELETE && !others.includes(SCROLL_LOCK)) return { vk: SCROLL_LOCK, problem: '' };
  return { vk: 0, problem: 'used' };
}

/** Who is in front: the game, the map over it, or something else. */
export type Front = 'game' | 'map' | 'other';
/** The key held this long asks for the mouse: the map takes the focus. A shorter tap opens or closes. */
export const HOLD_MS = 400;

/** The one line at the map's edge. */
export const mapLine = (key: string, focused: boolean): string => (focused ? `Tap ${key} or click the game to go back` : `Hold ${key} for the mouse, tap to close`);

/** Something else in front this long, and the map goes. */
export const AWAY_MS = 1000;
/** A hidden map is thrown away after this, so that its memory comes back. */
export const KEEP_MS = 5 * 60_000;

export type MapLook = {
  now: number;
  running: boolean;
  /** The key is set and works. */
  on: boolean;
  front: Front;
  window: 'none' | 'hidden' | 'shown';
  /** The map has had the focus since it was opened. */
  clicked: boolean;
  hiddenAt: number;
  awaySince: number;
};
export type MapDo = { hide: boolean; destroy: boolean; awaySince: number };

export function mapLook(s: MapLook): MapDo {
  const awaySince = s.window === 'shown' && s.front === 'other' ? s.awaySince || s.now : 0;
  const destroy = s.window !== 'none' && (!s.running || !s.on || (s.window === 'hidden' && s.now - s.hiddenAt >= KEEP_MS));
  // a click beside it, back into the game, closes it; so does something else staying in front
  const hide = s.window === 'shown' && ((s.clicked && s.front === 'game') || (!!awaySince && s.now - awaySince >= AWAY_MS));
  return { hide: hide && !destroy, destroy, awaySince };
}
