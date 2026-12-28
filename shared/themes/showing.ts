/**
 * What the player has just picked in Settings, "Appearance": on in the whole app at once, whatever seat it is for,
 * while the card is open. Pure; used by electron/modules/theme.ts only. Kept in memory, never stored.
 */
import { themeOfShip, type Seat, type ThemeChoice } from './choice';
import type { ThemeEntry } from './list';

/** The card says "still open" this often, and counts as closed after so long without a word (a crash, a lost message). */
export const STILL_MS = 20_000;
export const GONE_MS = 90_000;

/** `by`: the page it was picked on; only that page keeps it on or ends it. */
export interface Showing {
  id: string;
  by: number;
  at: number;
}

/** The look a click asks for. Auto: the ship the player sits in, else the last one since the app started, else Default. */
export function pickedLook(patch: Partial<ThemeChoice>, now: ThemeChoice, seat: Seat, list: readonly ThemeEntry[], auto: boolean): string {
  const known = (id: string) => (list.some((t) => t.id === id) ? id : 'default');
  const inShip = () => (now.ship !== 'auto' ? known(now.ship) : auto ? themeOfShip(seat.ship || seat.last, list) : 'default');
  return patch.foot !== undefined && now.foot !== 'same' ? known(now.foot) : inShip();
}
export const stillShowing = (s: Showing | null, by: number, at: number): Showing | null => (s && s.by === by ? { ...s, at } : s);
export const endShowing = (s: Showing | null, by: number): Showing | null => (s && s.by === by ? null : s);
export const inTime = (s: Showing | null, at: number): Showing | null => (s && at - s.at < GONE_MS ? s : null);
