/**
 * The position between two /showlocations: one real reading, moved along by what telemetry says (compass heading,
 * speed, climb, altitude). Pure functions; the caller keeps the state.
 *
 * What it cannot know: heading is where the nose points (sliding, strafing and reversing are not seen) and telemetry has
 * nothing at all on foot. So every carried position says how far off it may be, and it ends when that is too loose.
 */
import { advance } from './advance';
import { bearing, bodyAt, bodyById, groundDistance, nearestPlace, pointOf, spotOn, straightDistance, mod, wrap180, type NearPlace, type Site, type Vec } from './geo';

/** A reading is this exact: metres. */
export const FIX_ERROR = 30;
/** A named site is this big, as far as we know: metres. */
export const SITE_M = 1500;
/**
 * Added to the ± per metre carried along the nose, from a real flight (Dec 27): coupled and flying, the carried point
 * was 2 to 10 % of the distance off, so a quarter covers it about three times. Slower than `MANOEUVRE_SPEED` a ship
 * strafes, reverses and lands, and one reading there was off by nearly all it had moved: there, and wherever the
 * direction is not known, the truth may be twice the distance away (`BLIND_PER_METRE`).
 */
export const NOSE_PER_METRE = 0.25;
export const DRIFT_PER_METRE = 0.1;
export const BLIND_PER_METRE = 2;
export const MANOEUVRE_SPEED = 50;
/** Turning, the ship follows its nose late by about this long, seconds: added to the ± for every turn made. */
export const TURN_LAG_S = 2;
export const FAST_SPEED = 400;
/** A nose turning faster than this, degrees a second, says nothing about where the ship goes; nor for a while after. */
export const TURN_PER_S = 3;
export const SETTLE_S = 3;
/** A direction measured between two readings holds while the nose stays this near to where it was, degrees. */
export const TRACK_HOLD_DEG = 10;
/** Two readings show the ship flies where its nose points within this: then the ± is tight while nothing changes. */
export const NOSE_DEG = 15;
export const TIGHT_PER_METRE = 0.15;
/** Speed counts as unchanged within this share (and at least 10 m/s). */
export const SAME_SPEED = 0.15;
/** Slower than this is hovering: speed has no direction, so nothing moves. */
export const HOVER_SPEED = 1;
/** How fast somebody can get away on foot, m/s. */
export const FOOT_SPEED = 5;
/**
 * In a station or anywhere else that is not open ground, lifts, trams and another's ship move somebody on foot and
 * telemetry says nothing of it: two readings on a real flight (Dec 27) were 11 and 13 m/s apart.
 */
export const TRANSIT_SPEED = 14;
/** Further below a body's radius than this is not its surface. */
export const UNDERGROUND_M = 5000;
/** Faster than this is quantum travel, not flying, m/s. */
export const MAX_FLYING_SPEED = 2500;
/** Longest stretch between two frames that is worked out; anything more only widens the error. */
export const MAX_STEP_S = 1.5;
/**
 * At a body the estimate ends only when its ± says nothing: more than the body's radius, and never below this. Neither
 * a long flight nor an old reading ends it: the ± grows honestly instead. In open space it never does: a system is
 * millions of km wide, and a position with a big ± is far better than none.
 */
export const MAX_ERROR = 95_000;
const meaningless = (c: { bodyId: string | null; error: number }) => !!c.bodyId && c.error > Math.max(MAX_ERROR, bodyById(c.bodyId)!.radius);
/** A body is left this far beyond its zone, so that a ship at the edge does not go in and out. */
export const LEAVE_ZONE = 1.05;
/** Right after a reading, telemetry that still says "jumping" is the end of the jump the reading was taken after. */
export const JUMP_TAIL_MS = 10_000;
/** Telemetry gone this long is a real loss: what happened meanwhile cannot be told, so the position is over. */
export const LOST_MS = 10 * 60_000;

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
  /** The ship's radar height over the ground, metres; null when it says none. */
  above?: number | null;
  /** The flight computer holds the ship to its nose (not decoupled). Absent = not known. */
  coupled?: boolean;
};

export type Ended = 'quantum' | 'loose' | 'old';

export type Carry = {
  system: string;
  /** null = open space: a point that only gets looser, never moved. */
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
  /** The last real reading; null when there is none and the point is a named site. */
  readAt: number | null;
  /** The nose at the last frame, and how long it has been nearly still. */
  heading: number | null;
  steadyS: number;
  /** Where the reading was, and whether the nose has been still and the ship coupled ever since. */
  from: { lat: number; lon: number; height: number; steady: boolean; speed: number | null; /** The nose at the first frame after it. */ nose?: number | null };
  /** Since the reading: has the speed stayed, and has the ship been decoupled all the way? */
  even: boolean;
  off: boolean;
  /** Since the reading the game has said no heading at all (high up): only readings can tell the way. */
  blind: boolean;
  /** The climb is not known: the game says none and no two readings have shown one. Nothing is said of it then. */
  noClimb?: boolean;
  /** Put at a place the game names, not read: the height of that place's ground. */
  site?: number;
  /** The reading's own point. */
  fixPoint: Vec;
  /**
   * The way two readings showed, held while the speed stays: a velocity (m/s, system frame) in open space, a course
   * for a decoupled ship at a body, which telemetry says nothing about.
   */
  straight: { speed: number; v?: Vec; course?: number; /** m/s upwards between the two readings */ up?: number; held?: boolean; /** kept from above the heights telemetry says */ lost?: boolean } | null;
  /** Direction of travel less the nose, measured between two readings, and the nose it was measured at. */
  track: { offset: number; heading: number } | null;
  /** The readings before this one that may still tell the way, oldest first. */
  seen?: Seen[];
  /** The upward speed of the last frame. */
  climbed?: number;
  /** For the message: where the point moves along (absent = held), how fast the ± grows with it, and the climb. */
  course?: number;
  drift?: number;
  climb: number;
  /** Set while the ship was seen to fly where its nose points and neither nose nor speed has changed since. */
  tight: { heading: number; speed: number } | null;
  /** The body's turn was checked at known sites. */
  checked: boolean;
  ended: Ended | null;
};

/** A reading, and what the ship did from it to the next one: its speed, whether that stayed, decoupled all the way. */
export type Seen = { system: string; bodyId: string | null; at: number; lat: number; lon: number; height: number; point: Vec; speed: number | null; even: boolean; off: boolean; blind?: boolean };

export function startCarry(p: Vec, at: number, system?: string | null): Carry {
  const body = bodyAt(p, system);
  const s = body ? spotOn(body, p, at) : { lat: 0, lon: 0, height: 0 };
  return {
    system: body?.system ?? system ?? '', bodyId: body?.id ?? null, point: p, lat: s.lat, lon: s.lon, height: s.height,
    fixAt: at, at, error: FIX_ERROR, altitude0: null, height0: s.height, speed: 0, calm: false, ended: null,
    readAt: at, even: true, off: true, blind: true, noClimb: true, fixPoint: p, straight: null, heading: null, steadyS: 0, from: { lat: s.lat, lon: s.lon, height: s.height, steady: true, speed: null }, track: null, tight: null, checked: false, climb: 0,
  };
}

/** The game names the site the player is at: that beats an estimate that says somewhere else. */
export function siteCarry(site: Site, at: number, readAt: number | null): Carry {
  const s = { lat: site.lat, lon: site.lon, height: site.height };
  const c = startCarry(pointOf(site.body, s, at), at, site.body.system);
  return { ...c, ...s, bodyId: site.body.id, height0: s.height, site: s.height, error: SITE_M, readAt, even: false, from: { ...c.from, steady: false } };
}

/** The direction of travel, from the reading before and the one that follows it, when the nose was still all along. */
export function trackFrom(before: Carry, after: Carry): Carry['track'] {
  const body = after.bodyId ? bodyById(after.bodyId) : null;
  if (!body || before.bodyId !== after.bodyId || before.readAt === null || !before.from.steady || before.heading === null) return null;
  const moved = groundDistance(before.from, after, body.radius);
  return moved > 200 ? { offset: wrap180(bearing(before.from, after) - before.heading), heading: before.heading } : null;
}

const sane = (n: number | null): n is number => n !== null && Number.isFinite(n) && Math.abs(n) < 1e9;

/** One telemetry frame at time `now`. Returns a new state. */
/** Two readings tell the way only when they are this close together in time, ms, and the ship this fast, m/s. */
export const STRAIGHT_APART_MS: [number, number] = [3000, 90_000];
export const STRAIGHT_SPEED = 50;
/** And the way is held no longer than this after the second one. */
export const STRAIGHT_MS = 5 * 60_000;
/**
 * Readings are kept this long to compare with: read once a second, the one just before is too near to tell the way.
 * The one just before is compared whatever its age (up to STRAIGHT_APART_MS).
 */
export const SEEN_MS = 20_000;

/** The readings to compare a new one with, oldest first. */
function seenBy(before: Carry, after: Carry): Seen[] {
  if (before.ended || before.readAt === null) return [];
  const own: Seen = {
    system: before.system, bodyId: before.bodyId, at: before.readAt, lat: before.from.lat, lon: before.from.lon, height: before.from.height,
    point: before.fixPoint, speed: before.from.speed, even: before.even, off: before.off, blind: before.blind,
  };
  return [...(before.seen ?? []).filter((r) => after.fixAt - r.at <= SEEN_MS), own].filter((r) => r.system === after.system && r.bodyId === after.bodyId);
}

/**
 * The way the ship goes, from two readings at least 3 s apart, the nearest that fit. Only when the speed stayed all the
 * way between them and the straight line between them is as long as that speed flies in the time: a turn makes it shorter.
 */
export function straightFrom(before: Carry, after: Carry): Carry['straight'] {
  const seen = seenBy(before, after), speed = seen[seen.length - 1]?.speed ?? null;
  if (speed === null || speed < STRAIGHT_SPEED) return null;
  const body = after.bodyId ? bodyById(after.bodyId) : null;
  for (let i = seen.length - 1; i >= 0; i--) {
    const r = seen[i]!;
    // one stretch that was not straight ends what can be compared; at a body only a decoupled ship needs it, or one
    // the game says no heading of: coupled, the nose says where it goes
    if (!r.even || (body && !r.off && !r.blind) || r.speed === null || !sameSpeed(r.speed, speed)) return null;
    const ms = after.fixAt - r.at;
    if (ms < STRAIGHT_APART_MS[0]) continue;
    if (ms > STRAIGHT_APART_MS[1]) return null;
    const s = ms / 1000;
    const fits = (metres: number) => Math.abs(metres / s - speed) <= Math.max(10, 0.05 * speed);
    if (!body) {
      const d = { x: after.fixPoint.x - r.point.x, y: after.fixPoint.y - r.point.y, z: after.fixPoint.z - r.point.z };
      if (fits(Math.hypot(d.x, d.y, d.z))) return { speed, v: { x: d.x / s, y: d.y / s, z: d.z / s } };
    } else {
      const rise = after.from.height - r.height, long = Math.hypot(groundDistance(r, after, body.radius), rise);
      if (fits(long)) return { speed, course: bearing(r, after), up: (speed * rise) / long };
    }
  }
  return null;
}

/** What a new reading keeps of the carry before it: the direction of travel, and whether that is where the nose is. */
export function learnFrom(before: Carry, after: Carry): Carry {
  const track = trackFrom(before, after);
  const tight = track && Math.abs(track.offset) <= NOSE_DEG ? { heading: track.heading, speed: before.speed } : null;
  const straight = straightFrom(before, after) ?? keptWay(before, after);
  return { ...after, ...goingOn(before, after, straight), seen: seenBy(before, after), track, tight, straight };
}

/**
 * A reading says where the ship is, not that it has stopped sinking or lost its way: what the last frame said of the
 * flight stands until the next one is worked in, so that nothing sent in between says level or without a course.
 */
function goingOn(before: Carry, after: Carry, straight: Carry['straight']): Partial<Carry> {
  if (before.ended || before.system !== after.system || before.bodyId !== after.bodyId || after.at - before.at > QUIET_MS) return {};
  const { speed, drift } = before, way = after.bodyId ? straight?.course : undefined;
  // without a heading the readings' own climb is the newest there is
  const up = before.blind ? straight?.up : undefined;
  return { speed, climb: up ?? before.climb, climbed: up ?? before.climbed, noClimb: up === undefined && before.noClimb, course: way ?? before.course, drift: way === undefined ? drift : BLIND_PER_METRE };
}

/**
 * Decoupled, a reading says where the ship is, not that it now goes another way: the direction is kept. Two readings at
 * least 3 s apart with the ship decoupled all the way between them give a newer one, even when the speed changed.
 */
function keptWay(before: Carry, after: Carry): Carry['straight'] {
  const s = before.straight;
  if (!s || before.ended || before.system !== after.system || before.bodyId !== after.bodyId) return null;
  const body = after.bodyId ? bodyById(after.bodyId) : null;
  // a way that is not held yet is only the ship's own while it has stayed decoupled
  if (!s.held && !(body && (before.off || before.blind))) return null;
  if (!body) return s;
  const seen = seenBy(before, after);
  for (let i = seen.length - 1; i >= 0 && (seen[i]!.off || seen[i]!.blind); i--) {
    const r = seen[i]!;
    if (after.fixAt - r.at < STRAIGHT_APART_MS[0]) continue;
    const ground = groundDistance(r, after, body.radius), rise = after.from.height - r.height;
    return ground > 200 ? { ...s, course: bearing(r, after), up: (s.speed * rise) / Math.hypot(ground, rise) } : s;
  }
  return s;
}

const sameSpeed = (a: number, b: number) => Math.abs(a - b) <= Math.max(10, SAME_SPEED * b);

export function carryOn(c: Carry, m: Motion, now: number): Carry {
  if (c.ended || now <= c.at) return c;
  const dt = (now - c.at) / 1000;
  const n: Carry = { ...c, at: now };
  if (now - c.at > LOST_MS) return { ...n, ended: 'old' };
  if (m.quantum || (sane(m.speed) && m.speed > MAX_FLYING_SPEED)) {
    // a reading from just after a jump: the tail of that jump must not end it, a new jump does
    return !c.calm && now - c.fixAt < JUMP_TAIL_MS ? n : { ...n, ended: 'quantum' };
  }
  n.calm = true;
  if (!m.aboard) {
    n.straight = null;
    n.even = false;
    n.speed = n.climb = 0;
    n.noClimb = false;
    n.course = n.drift = undefined;
    n.error += (n.bodyId && n.height > -UNDERGROUND_M ? FOOT_SPEED : TRANSIT_SPEED) * dt;
    n.heading = null;
    n.steadyS = 0;
    n.from = { ...c.from, steady: false };
    return meaningless(n) ? { ...n, ended: 'loose' } : n;
  }
  n.speed = sane(m.speed) ? Math.abs(m.speed) : c.speed;
  const stepS = Math.min(dt, MAX_STEP_S);
  n.error += n.speed * (dt - stepS);
  const turned = m.heading === null || c.heading === null ? null : Math.abs(wrap180(m.heading - c.heading));
  const still = m.heading !== null && (turned === null || turned <= TURN_PER_S * Math.max(dt, 0.5));
  // the first frame has nothing to compare with: it counts as settled
  // not said is not the same as switched off: only an explicit "decoupled" takes the nose's direction away
  const coupled = m.coupled !== false;
  n.steadyS = !still || !coupled ? 0 : c.heading === null && c.at === c.fixAt ? SETTLE_S : c.steadyS + stepS;
  n.heading = m.heading;
  const speed0 = c.from.speed ?? n.speed;
  n.from = { ...c.from, speed: speed0, nose: c.from.nose ?? m.heading };
  // a slow turn is a turn: the straight line between its two ends is not where the nose pointed
  if (m.heading !== null && n.from.nose != null && Math.abs(wrap180(m.heading - n.from.nose)) > TRACK_HOLD_DEG) n.from.steady = false;
  if (!sameSpeed(n.speed, speed0) || m.landed) n.even = false;
  if (m.coupled !== false) n.off = false;
  if (m.heading !== null) n.blind = false;
  const s = n.straight;
  // decoupled and still moving: the ship goes on the way it had, whatever the nose does
  const drifting = !coupled && !m.landed && n.speed >= HOVER_SPEED;
  // high up the game says neither heading nor altitude any more, while the ship flies on
  const unsaid = m.heading === null && m.altitude === null && !m.landed && n.speed >= HOVER_SPEED;
  if (s) {
    // (coupled, the nose says the way; high up there is none to say it)
    if (coupled && m.heading !== null && (s.course !== undefined || s.held)) n.straight = null;
    else if (s.held) {
      if (!drifting && !(s.lost && unsaid)) n.straight = null;
    } else if (!n.even || !sameSpeed(n.speed, s.speed) || now - c.fixAt > STRAIGHT_MS) n.straight = drifting ? { ...s, held: true } : null;
  } else if (drifting && c.course !== undefined) n.straight = { speed: c.speed, course: c.course, held: true };
  // on its way up past them: it goes on the way and as steeply as it last said, with the wide ± of not knowing
  if (unsaid && !n.straight && c.bodyId && c.course !== undefined && c.speed >= HOVER_SPEED && (c.climbed ?? c.climb) > 0) n.straight = { speed: c.speed, course: c.course, up: c.climbed ?? c.climb, held: true, lost: true };
  if (!m.landed && ((n.speed > 0.5 && n.steadyS <= 0) || !sameSpeed(n.speed, speed0))) n.from.steady = false;
  if (n.tight && (m.landed || n.steadyS < SETTLE_S || m.heading === null || Math.abs(wrap180(m.heading - n.tight.heading)) > TRACK_HOLD_DEG || !sameSpeed(n.speed, n.tight.speed))) n.tight = null;
  n.course = n.drift = undefined;
  n.climb = n.climbed = 0;
  n.noClimb = false;
  if (!m.landed && n.speed >= HOVER_SPEED) {
    // no climb from the game: what two readings showed, else it is not known
    const kept = n.straight?.lost ? Math.min(n.speed, (n.straight.up! * n.speed) / n.straight.speed) : n.straight?.up;
    const read = m.heading === null ? kept : undefined;
    // (above the heights it reports the game says "climb 0" whatever the ship does: what was kept counts)
    const climb = n.straight?.lost ? kept! : sane(m.climb) ? m.climb : read ?? 0;
    n.noClimb = !sane(m.climb) && read === undefined;
    const body = c.bodyId ? bodyById(c.bodyId) : null;
    // coupled, the ship goes where its nose points, a turn included: standing still would be further off
    if (body && coupled && m.heading !== null) {
      const track = c.track && Math.abs(wrap180(m.heading - c.track.heading)) <= TRACK_HOLD_DEG ? c.track.offset : 0;
      n.course = mod(m.heading + track, 360);
      const known = m.coupled === true && n.speed >= MANOEUVRE_SPEED;
      n.drift = !known ? BLIND_PER_METRE : n.speed >= FAST_SPEED ? DRIFT_PER_METRE : n.tight ? TIGHT_PER_METRE : NOSE_PER_METRE;
      if (known && turned !== null) n.error += n.speed * TURN_LAG_S * ((turned * Math.PI) / 180);
    }
    n.climb = n.climbed = climb;
    if (body && n.straight?.course !== undefined) {
      n.course = n.straight.course;
      n.drift = BLIND_PER_METRE;
    }
    // the one rule the server and the map carry on with, too
    // over the step the ship went at the mean of the frame before and this one, not at where it has just got to
    const both = c.course !== undefined && n.course !== undefined && dt <= MAX_STEP_S;
    const moved = advance({
      radius: body?.radius, lat: n.lat, lon: n.lon, alt: c.height, error: n.error, drift: n.drift,
      speed: both ? (c.speed + n.speed) / 2 : n.speed,
      climb: both ? ((c.climbed ?? climb) + climb) / 2 : climb,
      course: both ? mod(c.course! + wrap180(n.course! - c.course!) / 2, 360) : n.course,
    }, stepS);
    n.lat = moved.lat!;
    n.lon = moved.lon!;
    n.error = moved.error;
    n.height += climb * stepS;
    const v = !body ? n.straight?.v : undefined;
    if (v) {
      // kept through a change of speed: the same direction, at the speed flown now
      const t = n.straight!.held ? (stepS * n.speed) / n.straight!.speed : stepS;
      n.point = { x: n.point.x + v.x * t, y: n.point.y + v.y * t, z: n.point.z + v.z * t };
      // the same upper bound as with a course: the ship may have turned where nothing shows it
      n.error += n.speed * stepS * (BLIND_PER_METRE - 1);
    }
  }
  // The game's own altitude beats adding up the climb: its change since the reading is added to the reading's height.
  if (sane(m.altitude)) {
    if (n.altitude0 === null) {
      n.altitude0 = m.altitude;
      n.height0 = n.height;
    } else n.height = n.height0 + (m.altitude - n.altitude0);
  }
  // A named place is as wide as a city and its ground is not where the ship is. The game's altitude counts from the
  // same level as ours, so it is the height; without it, the place's ground and the radar over it.
  if (n.site !== undefined && m.aboard) {
    if (sane(m.altitude)) (n.height = m.altitude), (n.altitude0 = m.altitude), (n.height0 = m.altitude);
    else if (m.above != null && sane(m.above)) n.height = n.site + m.above;
  }
  // never under the ground the ship's own radar shows (the altitude less it)
  if (m.aboard && m.above != null && sane(m.above) && sane(m.altitude)) n.height = Math.max(n.height, m.altitude - m.above);
  const body = c.bodyId ? bodyById(c.bodyId) : null;
  // out of the body's space: from here on a point in the system, which the planet no longer carries round
  if (body && body.radius + n.height > body.zone * LEAVE_ZONE) {
    n.point = pointOf(body, n, now);
    n.bodyId = null;
  }
  return meaningless(n) ? { ...n, ended: 'loose' } : n;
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
 * with the position; it does not make the app ask for readings more often. Remove an entry once it is confirmed
 * (Nyx I is: a landing at a named site, Dec 27).
 */
export const UNCONFIRMED_M = 4000;
/**
 * Bodies whose turn a second reading of the game's data (July 2026) does not share: how far that puts a place on the
 * ground, metres. Fuego has no turn there at all: it could be anywhere round its circle.
 */
export const TURN_DOUBT_M: Record<string, number> = { yela: 16_000, adir: 270_000, vuur: 145_000, fuego: Math.round(Math.PI * 465_670) };
function unconfirmed(c: Carry): number {
  if (!c.bodyId || c.checked || c.bodyId === 'nyx-i') return 0;
  return TURN_DOUBT_M[c.bodyId] ?? (c.bodyId === 'hurston' || c.system === 'pyro' || c.system === 'nyx' ? UNCONFIRMED_M : 0);
}

export function livePosition(c: Carry | null, now: number): LivePosition | null {
  if (!c || c.ended) return null;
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
  return { bearing: bearing(a, b), distance: straightDistance(a, b, body.radius) };
}
