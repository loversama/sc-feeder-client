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
/** When one is due, this short a pause after a key, button, stick or mouse movement does (in a ship). */
export const DUE_QUIET_MS = 400;
/** A key reported down this long while the ship does nothing different is not somebody using it. */
export const STUCK_MS = 20_000;

/**
 * Keys that count however long they are down: held, they would type into the chat or change what Enter and paste do
 * (letters, digits, space, punctuation, the numpad, Shift, Ctrl, Alt, Windows, Enter, Escape, Tab, Backspace), and the
 * two main mouse buttons, which fire.
 */
export function typesOrModifies(vk: number): boolean {
  return [0x01, 0x02, 0x08, 0x09, 0x0d, 0x10, 0x11, 0x12, 0x1b, 0x20, 0x5b, 0x5c, 0xe2].includes(vk) ||
    (vk >= 0x30 && vk <= 0x5a) || (vk >= 0x60 && vk <= 0x6f) || (vk >= 0xa0 && vk <= 0xa5) || (vk >= 0xba && vk <= 0xc0) || (vk >= 0xdb && vk <= 0xdf);
}

export type DueInput = {
  now: number;
  /** Why a reading is needed (shared/location/ask.ts). */
  reason: string;
  situation: string;
  fixAt: number | null;
  position: { error: number; height: number } | null;
  footFixes?: number | null;
};

/** Needed so much that a shorter pause is used: no position, just arrived, stood still, left the seat, or old and loose. */
export function isDue(i: DueInput): boolean {
  if (i.fixAt === null || ['first', 'arrived', 'standing', 'lost', 'route'].includes(i.reason)) return true;
  if (i.situation === 'foot' && i.footFixes === 0) return true;
  return i.now - i.fixAt >= DUE_AFTER_MS && (!i.position || i.position.error >= Math.max(GOOD_M, GOOD_OF_HEIGHT * i.position.height));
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

/** Whether the ship has held its course for STEADY_MS. */
export class Steady {
  #seen: { at: number; s: ShipSample }[] = [];

  constructor(private readonly ms = STEADY_MS) {}

  next(s: ShipSample | undefined, now: number): boolean {
    const last = this.#seen[this.#seen.length - 1];
    // a hole in the telemetry says nothing about what happened in it
    if (!s || (last && now - last.at > 1000)) this.#seen = [];
    if (!s) return false;
    this.#seen.push({ at: now, s });
    // one sample from at least STEADY_MS ago is kept
    while (this.#seen.length > 1 && now - this.#seen[1].at >= this.ms) this.#seen.shift();
    return now - this.#seen[0].at >= this.ms && this.#seen.every((x) => unchanged(x.s, s));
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
