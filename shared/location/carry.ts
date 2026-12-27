/**
 * The position between two /showlocations: one real reading, moved along by what telemetry says (compass heading,
 * speed, climb, altitude). Pure functions; the caller keeps the state.
 *
 * What it cannot know: heading is where the nose points (sliding, strafing and reversing are not seen) and telemetry has
 * nothing at all on foot. So every carried position says how far off it may be, and it ends when that is too loose.
 */
import { bearing, bodyAt, bodyById, groundDistance, nearestPlace, spotOn, step, type NearPlace, type Vec } from './geo';

/** A reading is this exact: metres. */
export const FIX_ERROR = 30;
/** Added per metre carried on. */
export const DRIFT_PER_METRE = 0.1;
/** How fast somebody can get away on foot, m/s. */
export const FOOT_SPEED = 5;
/** Faster than this is quantum travel or open space, not flying over a body, m/s. */
export const MAX_FLYING_SPEED = 2500;
/** Longest stretch between two frames that is worked out; anything more only widens the error. */
export const MAX_STEP_S = 1.5;
/** Looser than this is no position any more, metres. */
export const TOO_LOOSE = 5000;
/** High up, this share of the height is still close enough to show (the next reading is asked for at half of it). */
export const END_OF_HEIGHT = 0.1;
/** Right after a reading, telemetry that still says "jumping" is the end of the jump the reading was taken after. */
export const JUMP_TAIL_MS = 10_000;
/** A reading older than this is over, however still the ship stood. */
export const MAX_AGE_MS = 30 * 60_000;

export type Motion = {
  /** Is the player in a vehicle that reports flight data? */
  aboard: boolean;
  heading: number | null;
  speed: number | null;
  /** Vertical speed, m/s. */
  climb: number | null;
  /** The game's altitude, metres. */
  altitude: number | null;
  landed: boolean;
  /** Quantum drive under way. */
  quantum: boolean;
};

export type Ended = 'quantum' | 'left' | 'loose' | 'old';

export type Carry = {
  system: string;
  /** null = a reading in open space: a point that only gets looser, never moved. */
  bodyId: string | null;
  point: Vec;
  lat: number;
  lon: number;
  height: number;
  /** When the last real reading was. */
  fixAt: number;
  /** When the last telemetry frame was worked in. */
  at: number;
  error: number;
  /** The game's altitude at the first frame after the reading, to follow its changes. */
  altitude0: number | null;
  height0: number;
  speed: number;
  /** A frame outside a jump has been seen since the reading. */
  calm: boolean;
  ended: Ended | null;
};

export function startCarry(p: Vec, at: number, system?: string | null): Carry {
  const body = bodyAt(p, system);
  const s = body ? spotOn(body, p, at) : { lat: 0, lon: 0, height: 0 };
  return {
    system: body?.system ?? system ?? '', bodyId: body?.id ?? null, point: p, lat: s.lat, lon: s.lon, height: s.height,
    fixAt: at, at, error: FIX_ERROR, altitude0: null, height0: s.height, speed: 0, calm: false, ended: null,
  };
}

const sane = (n: number | null): n is number => n !== null && Number.isFinite(n) && Math.abs(n) < 1e9;

/** One telemetry frame at time `now`. Returns a new state. */
export function carryOn(c: Carry, m: Motion, now: number): Carry {
  if (c.ended || now <= c.at) return c;
  const dt = (now - c.at) / 1000;
  const n: Carry = { ...c, at: now };
  if (now - c.fixAt > MAX_AGE_MS) return { ...n, ended: 'old' };
  if (m.quantum || (sane(m.speed) && m.speed > MAX_FLYING_SPEED)) {
    // a reading from just after a jump: the tail of that jump must not end it, a new jump does
    return !c.calm && now - c.fixAt < JUMP_TAIL_MS ? n : { ...n, ended: 'quantum' };
  }
  n.calm = true;
  if (!m.aboard) {
    n.speed = 0;
    n.error += FOOT_SPEED * dt;
  } else {
    n.speed = sane(m.speed) ? Math.abs(m.speed) : c.speed;
    const stepS = Math.min(dt, MAX_STEP_S);
    n.error += n.speed * (dt - stepS);
    if (!m.landed) {
      const climb = sane(m.climb) ? m.climb : 0;
      const ground = Math.sqrt(Math.max(0, n.speed * n.speed - climb * climb)) * stepS;
      const body = c.bodyId ? bodyById(c.bodyId) : null;
      if (!body) n.error += n.speed * stepS;
      else if (m.heading === null) n.error += ground;
      else if (ground > 0.05) {
        const to = step(c, m.heading, ground, body.radius + Math.max(0, c.height));
        n.lat = to.lat;
        n.lon = to.lon;
        n.error += ground * DRIFT_PER_METRE;
      }
      n.height += climb * stepS;
    }
    // The game's own altitude beats adding up the climb: its change since the reading is added to the reading's height.
    if (sane(m.altitude)) {
      if (n.altitude0 === null) {
        n.altitude0 = m.altitude;
        n.height0 = n.height;
      } else n.height = n.height0 + (m.altitude - n.altitude0);
    }
    const body = c.bodyId ? bodyById(c.bodyId) : null;
    // climbed away since the reading: a reading taken high up (right after a jump) stays
    if (body && n.height - n.height0 > body.radius * 0.2) return { ...n, ended: 'left' };
  }
  if (n.error > Math.max(TOO_LOOSE, END_OF_HEIGHT * n.height)) return { ...n, ended: 'loose' };
  return n;
}

/** What may be shown and shared at `now`; null when there is nothing honest to show. */
export type LivePosition = {
  system: string;
  bodyId: string | null;
  bodyName: string;
  lat: number;
  lon: number;
  height: number;
  /** False: the reading itself. True: moved along since, so an estimate. */
  estimate: boolean;
  /** How far off it may be, metres. */
  error: number;
  fixAt: number;
  near: NearPlace | null;
};

/** Telemetry quiet longer than this: nothing is shown until it is back. */
export const QUIET_MS = 10_000;

/**
 * Turning not yet confirmed by a real reading there: latitude and longitude may be this far off (metres). Only said
 * with the position; it does not make the app ask for readings more often. Remove an entry once it is confirmed.
 */
export const UNCONFIRMED_M = 4000;
const unconfirmed = (c: Carry) => (c.bodyId && (c.bodyId === 'hurston' || c.system === 'pyro' || c.system === 'nyx') ? UNCONFIRMED_M : 0);

export function livePosition(c: Carry | null, now: number): LivePosition | null {
  if (!c || c.ended || now - c.fixAt > MAX_AGE_MS) return null;
  if (now - c.at > QUIET_MS && now - c.fixAt > QUIET_MS) return null;
  const body = c.bodyId ? bodyById(c.bodyId) : null;
  const moved = c.error > FIX_ERROR + 1;
  return {
    system: c.system, bodyId: c.bodyId, bodyName: body?.name ?? '', lat: c.lat, lon: c.lon, height: c.height,
    estimate: moved, error: Math.round(c.error + unconfirmed(c)), fixAt: c.fixAt, near: body ? nearestPlace(body, c) : null,
  };
}

/** The way from one player to another on the same body; null when they are not on one. */
export function wayTo(a: LivePosition, b: Pick<LivePosition, 'bodyId' | 'lat' | 'lon' | 'height'>): { bearing: number; distance: number } | null {
  if (!a.bodyId || a.bodyId !== b.bodyId) return null;
  const body = bodyById(a.bodyId)!;
  return { bearing: bearing(a, b), distance: Math.hypot(groundDistance(a, b, body.radius), b.height - a.height) };
}
