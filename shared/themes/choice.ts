/**
 * Which look the app wears: the player's choice, and Auto, which follows the ship they sit in. Pure; decided in one
 * place only (electron/modules/theme.ts), no window works it out for itself.
 *
 * Auto is private. What comes out of here stays on this PC: it is in no request, no log and no stored setting.
 */
import type { ThemeEntry } from './list';

/** `ship`: a theme's id, 'default' or 'auto'. `foot`: a theme's id, 'default' or 'same' (as in the ship). */
export interface ThemeChoice {
  ship: string;
  foot: string;
}
/** Nobody has chosen yet: in a ship its maker's look, on foot VOIDLOG's own. */
export const START_CHOICE: ThemeChoice = { ship: 'auto', foot: 'default' };

/** On since no script from another address runs in the website's pages (PLAN-050, B2). Off, a stored 'auto' counts as Default. */
export const AUTO_READY: boolean = true;

/** Stored by this or another version. A name this version doesn't know is kept, and worn as Default. */
export function readChoice(raw: unknown): ThemeChoice {
  const r = (raw ?? {}) as Partial<Record<keyof ThemeChoice, unknown>>;
  const name = (v: unknown, or: string) => (typeof v === 'string' && /^[a-z][a-z-]{0,23}$/.test(v) ? v : or);
  const ship = name(r.ship, START_CHOICE.ship);
  return { ship: ship === 'same' ? START_CHOICE.ship : ship, foot: name(r.foot, START_CHOICE.foot) === 'auto' ? START_CHOICE.foot : name(r.foot, START_CHOICE.foot) };
}

/** `TMBL_Nova` -> the theme of its maker; Default for makers without one. */
export function themeOfShip(className: string, list: readonly ThemeEntry[]): string {
  const maker = /^([A-Z]{3,5})_/.exec(className)?.[1];
  return (maker && list.find((t) => t.makers.includes(maker))?.id) || 'default';
}

/** Sitting this long before a ship counts as boarded, and out of the seat this long before it is left: short stops change nothing. */
export const BOARD_MS = 5_000;
export const LEAVE_MS = 30_000;

export interface Reading {
  /** ms, a clock that only goes forward */
  at: number;
  /** class name of the ship or vehicle the player sits in, '' = in none, or nothing is known (game closed) */
  ship: string;
  /** in a fight or a jump: nothing changes until it is over */
  busy: boolean;
}
export interface Seat {
  /** the settled answer: '' = on foot */
  ship: string;
  /** the ship before that, for "same as in the ship" */
  last: string;
  want: string;
  since: number;
}
export const NO_SEAT: Seat = { ship: '', last: '', want: '', since: 0 };

export function stepSeat(s: Seat, r: Reading): Seat {
  const next = r.ship === s.want ? s : { ...s, want: r.ship, since: r.at };
  if (next.want === next.ship || r.busy || r.at - next.since < (next.want ? BOARD_MS : LEAVE_MS)) return next;
  return { ...next, ship: next.want, last: next.want || next.ship };
}

/** Without waiting: the player has just chosen, and sees what they chose. */
export const seatedNow = (s: Seat, r: Reading): Seat => ({ ship: r.ship, last: r.ship || s.last, want: r.ship, since: r.at });

/** Does the look depend on the seat right now? If not, a look at it now and then is enough, for the last ship of the session. */
export const followsSeat = (c: ThemeChoice, auto = AUTO_READY): boolean => (auto && c.ship === 'auto') || c.foot !== 'same';

/** The theme to wear now, always one of the list or 'default'. */
export function themeNow(c: ThemeChoice, seat: Seat, list: readonly ThemeEntry[], auto = AUTO_READY): string {
  const known = (id: string) => (list.some((t) => t.id === id) ? id : 'default');
  const inShip = (className: string) => (c.ship !== 'auto' ? known(c.ship) : auto ? themeOfShip(className, list) : 'default');
  if (seat.ship) return inShip(seat.ship);
  return c.foot === 'same' ? inShip(seat.last) : known(c.foot);
}
