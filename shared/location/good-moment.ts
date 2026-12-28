/**
 * Never while somebody steers, fights or walks. Typing the command costs the player a moment of their inputs, so it
 * waits for a moment in which that costs nothing: a ship that stands or holds its course, a player who stands still.
 * Pure. Sticks and pads can't be seen, so steering is read from what the ship does.
 */

/** In a ship: heading, speed, climb and gear the same for this long. */
export const STEADY_MS = 3000;
/** Away from planets the game gives no heading, so a turn can't be seen: this long unchanged and untouched. */
export const SPACE_STEADY_MS = 20_000;
/** This long after a jump it may ask there without that. */
export const AFTER_ARRIVAL_MS = 15_000;
/** Under way and nearer to the ground than this: never. */
export const LOW_M = 300;
/** A ship: this long after a hit or a shot. On foot: after a hit. */
export const SHIP_FIGHT_MS = 20_000;
export const FOOT_FIGHT_MS = 60_000;
/** On foot: no key, button or mouse movement for this long counts as standing still. */
export const FOOT_STILL_MS = 5000;
/** Asked no more often than this. */
export const FLYING_EVERY_MS = 60_000;
export const FOOT_AT_MOST_MS = 180_000;
/** After a try the player broke off; after BROKEN_IN_A_ROW of them. */
export const BROKEN_REST_MS = 20_000;
export const BROKEN_AGAIN_MS = 120_000;
export const BROKEN_IN_A_ROW = 3;
/** A reading this old whose position is no longer good enough is due. */
export const DUE_AFTER_MS = 120_000;
/** When one is due, this long without a key, button or stick does (in a ship); moving the mouse alone is not input then. */
export const DUE_QUIET_MS = 1000;
/** And this long unchanged is a held course, when the position is no longer good enough. */
export const DUE_STEADY_MS = 1000;
/** A key reported down this long while the ship does nothing different is not somebody using it. */
export const STUCK_MS = 20_000;

/**
 * Keys that count however long they are down: held, they would type into the chat, change what Enter and paste do or do
 * something in the game (letters, digits, space, punctuation, the numpad, Shift, Ctrl, Alt, Windows, Enter, Escape, Tab,
 * Backspace, F1 to F12), and the two main mouse buttons, which fire.
 */
export function alwaysCounts(vk: number): boolean {
  return [0x01, 0x02, 0x08, 0x09, 0x0d, 0x10, 0x11, 0x12, 0x1b, 0x20, 0x5b, 0x5c, 0xe2].includes(vk) ||
    (vk >= 0x30 && vk <= 0x5a) || (vk >= 0x60 && vk <= 0x7b) || (vk >= 0xa0 && vk <= 0xa5) || (vk >= 0xba && vk <= 0xc0) || (vk >= 0xdb && vk <= 0xdf);
}

/** What kind of key, for the log: never which one. */
export function keyKind(vk: number): 'mouse button' | 'letter' | 'modifier' | 'function key' | 'arrow' | 'other key' {
  if ([1, 2, 4, 5, 6].includes(vk)) return 'mouse button';
  if (vk >= 0x30 && vk <= 0x5a) return 'letter';
  if ((vk >= 0x10 && vk <= 0x12) || vk === 0x5b || vk === 0x5c || (vk >= 0xa0 && vk <= 0xa5)) return 'modifier';
  if (vk >= 0x70 && vk <= 0x87) return 'function key';
  return vk >= 0x25 && vk <= 0x28 ? 'arrow' : 'other key';
}

export type DueInput = {
  now: number;
  situation: string;
  fixAt: number | null;
  arrivedAt: number | null;
  standingSince: number | null;
  position: { error: number; height: number } | null;
  inTown?: boolean;
  footFixes?: number | null;
  routeSince?: number | null;
};

/** Too far off to leave as it is. */
export const overLimit = (p: { error: number; height: number } | null) => !p || p.error >= Math.max(GOOD_M, GOOD_OF_HEIGHT * p.height);

/**
 * Needed so much that a shorter pause is used: a route waits, just out of a jump, landed or stopped, just left the seat,
 * or no reading for DUE_AFTER_MS and the position over the limit.
 */
export function isDue(i: DueInput): boolean {
  if (i.situation === 'quantum') return false;
  if (i.routeSince != null && (i.fixAt === null || i.fixAt < i.routeSince)) return true;
  if (i.fixAt === null) return true;
  if (i.situation === 'foot' && i.inTown) return false;
  if (i.arrivedAt !== null && i.arrivedAt > i.fixAt) return true;
  if (i.situation === 'standing' && i.standingSince !== null && i.fixAt < i.standingSince) return true;
  if (i.situation === 'foot' && i.footFixes === 0) return true;
  return i.now - i.fixAt >= DUE_AFTER_MS && overLimit(i.position);
}

/** A carried position nearer than this (or than this share of the height) is good enough in flight. */
export const GOOD_M = 1000;
export const GOOD_OF_HEIGHT = 0.05;

export type ShipSample = { heading: number | null; speed: number; climb: number; radar: number | null; gear: string; landed: boolean };

/** Two samples that are the same flight, within the noise of the readings. */
export function unchanged(a: ShipSample, b: ShipSample): boolean {
  const turn = a.heading === null || b.heading === null ? (a.heading === b.heading ? 0 : 180) : Math.abs(((a.heading - b.heading + 540) % 360) - 180);
  return turn <= 2 && Math.abs(a.speed - b.speed) <= Math.max(2, a.speed * 0.02) && Math.abs(a.climb - b.climb) <= 3 && a.gear === b.gear && a.landed === b.landed;
}

/** Faster speeding up or slowing than this, m/s each second, is not calm flying. */
export const EVEN_MOST = 30;

/** `ms` after `from`: the same course, and the speed where `rate` takes it. */
export function stillEven(from: ShipSample, rate: number, s: ShipSample, ms: number): boolean {
  return unchanged({ ...from, speed: from.speed + (rate * ms) / 1000, climb: s.climb }, s);
}

/** Whether the ship has held its course for STEADY_MS. */
export class Steady {
  #seen: { at: number; s: ShipSample }[] = [];

  /** `even`: speeding up or slowing at one rate counts as steady too (evenly below). */
  constructor(private readonly ms = STEADY_MS, private readonly even = false) {}

  /** Speed gained each second over what is remembered, m/s. */
  get rate(): number {
    const a = this.#seen[0], b = this.#seen[this.#seen.length - 1];
    return !a || b.at <= a.at ? 0 : ((b.s.speed - a.s.speed) / (b.at - a.at)) * 1000;
  }

  next(s: ShipSample | undefined, now: number): boolean {
    const last = this.#seen[this.#seen.length - 1];
    // a hole in the telemetry says nothing about what happened in it
    if (!s || (last && now - last.at > 1000)) this.#seen = [];
    if (!s) return false;
    this.#seen.push({ at: now, s });
    // one sample from at least STEADY_MS ago is kept
    while (this.#seen.length > 1 && now - this.#seen[1].at >= this.ms) this.#seen.shift();
    if (now - this.#seen[0].at < this.ms) return false;
    if (!this.even) return this.#seen.every((x) => unchanged(x.s, s));
    const first = this.#seen[0], rate = this.rate;
    return Math.abs(rate) <= EVEN_MOST && this.#seen.every((x) => stillEven(first.s, rate, x.s, x.at - first.at));
  }
}

export type CalmInput = {
  now: number;
  aboard: boolean;
  ship?: ShipSample;
  steady: boolean;
  /** Set away from planets and moons. */
  away?: { arrivedAt: number | null; steadyLong: boolean; lastInputAt: number | null };
  /** A turret or a station that is being worked. */
  turret?: boolean;
  gunInHand?: boolean;
  lastFightAt?: number | null;
  /** The last shot: the fire button in a ship under way. */
  lastShotAt?: number | null;
};

/** null = nobody is busy; else why not, in the log's words. */
export function busyWith(i: CalmInput): 'turret' | 'gun in hand' | 'in a fight' | 'low' | 'steering' | null {
  const within = (at: number | null | undefined, ms: number) => at !== null && at !== undefined && i.now - at < ms;
  if (i.turret) return 'turret';
  if (!i.aboard) return i.gunInHand ? 'gun in hand' : within(i.lastFightAt, FOOT_FIGHT_MS) ? 'in a fight' : null;
  if (within(i.lastFightAt, SHIP_FIGHT_MS) || within(i.lastShotAt, SHIP_FIGHT_MS)) return 'in a fight';
  const s = i.ship;
  if (s && !s.landed && s.speed >= 1 && s.radar !== null && s.radar < LOW_M) return 'low';
  if (s && !i.steady) return 'steering';
  const a = i.away;
  if (s && a && s.speed >= 1 && !within(a.arrivedAt, AFTER_ARRIVAL_MS) && (!a.steadyLong || within(a.lastInputAt, SPACE_STEADY_MS))) return 'steering';
  return null;
}
