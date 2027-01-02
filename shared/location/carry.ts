/**
 * The position between two /showlocations: one real reading, moved along by what telemetry says (compass heading,
 * speed, climb, altitude). Pure functions; the caller keeps the state.
 *
 * What it cannot know: heading is where the nose points (sliding, strafing and reversing are not seen) and telemetry has
 * nothing at all on foot. So every carried position says how far off it may be, and it ends when that is too loose.
 */
import { advance } from './advance';
import { fitWay, wayAt, type TrackFix, type V3, type Way } from './track';
import { bearing, bodyAt, bodyById, groundDistance, nearestPlace, pointOf, spotOn, straightDistance, mod, wrap180, rad, deg, type Body, type NearPlace, type Site, type Vec } from './geo';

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
/** With readings coming in all the time the way flown is measured over about this long, ms; never over more than twice that. */
export const MOVED_MS = 3000;
/** Less than this over the ground between the two says nothing about the way, metres. */
export const MOVED_M = 25;
/** This long after the last reading the way it showed still counts in full, seconds: readings a second apart change nothing. */
export const FADE_AFTER_S = 1;
/**
 * Decoupled, with the nose this far off the way flown and that way the same (within `DRIFT_SAME_DEG`) for `MOVED_MS`:
 * the ship is drifting past its nose and does not go over to it.
 */
export const DRIFT_OFF_DEG = 60;
export const DRIFT_SAME_DEG = 10;
/** The way the readings showed counts less the longer ago the last of them was; the nose takes over, seconds. */
export const FADE_S = 5;

/** The compass degrees to move along, `seconds` into going over from the way flown (`course`) to the nose. */
export function fadedCourse(course: number, nose: number, seconds: number): number {
  const w = Math.exp(-Math.max(0, seconds) / FADE_S), a = rad(course), b = rad(nose);
  return mod(deg(Math.atan2(w * Math.sin(a) + (1 - w) * Math.sin(b), w * Math.cos(a) + (1 - w) * Math.cos(b))), 360);
}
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
  from: { lat: number; lon: number; height: number; steady: boolean; speed: number | null; /** The nose at the first frame after it. */ nose?: number | null; /** `flown` at the reading. */ flown: number };
  /** Since the reading: has the ship been decoupled all the way? */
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
   * The way the ship is carried on besides its nose: what the readings show (`way`, refreshed here every frame), or
   * the course it had, held while decoupled or above the heights the game reports. A velocity (m/s, system frame) in
   * open space, a course at a body.
   */
  straight: { speed: number; v?: Vec; course?: number; /** m/s upwards */ up?: number; held?: boolean; /** kept from above the heights telemetry says */ lost?: boolean } | null;
  /** The way the readings show (track.ts): in the system's axes, or east, north, up where `body` is set. */
  way: (Way & { /** `flown` at its newest reading */ s0: number; body: string | null }) | null;
  /** Metres flown by telemetry's speed since the first reading. */
  flown: number;
  /** Stood, hovered or was on foot since the last reading: it tells nothing about the way any more. */
  stopped?: boolean;
  /** Direction of travel less the nose, measured between two readings, and the nose it was measured at. */
  track: { offset: number; heading: number } | null;
  /** The readings before this one that may still tell the way, oldest first. */
  seen?: Seen[];
  /** The way flown over the last seconds before the reading, compass degrees; only while readings follow each other closely. */
  moved?: number | null;
  /** Decoupled with the nose well off: the way flown and since when it has been that way. */
  slid?: { course: number; since: number } | null;
  /** Not said to be decoupled at the last frame. */
  coupled?: boolean;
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

/** An earlier reading and how far the ship had flown by then. */
export type Seen = { system: string; bodyId: string | null; at: number; lat: number; lon: number; height: number; point: Vec; /** `Carry.flown` then */ s: number };

export function startCarry(p: Vec, at: number, system?: string | null): Carry {
  const body = bodyAt(p, system);
  const s = body ? spotOn(body, p, at) : { lat: 0, lon: 0, height: 0 };
  return {
    system: body?.system ?? system ?? '', bodyId: body?.id ?? null, point: p, lat: s.lat, lon: s.lon, height: s.height,
    fixAt: at, at, error: FIX_ERROR, altitude0: null, height0: s.height, speed: 0, calm: false, ended: null,
    readAt: at, off: true, blind: true, noClimb: true, fixPoint: p, straight: null, way: null, flown: 0, heading: null, steadyS: 0, from: { lat: s.lat, lon: s.lon, height: s.height, steady: true, speed: null, flown: 0 }, track: null, tight: null, checked: false, climb: 0,
  };
}

/** The game names the site the player is at: that beats an estimate that says somewhere else. */
export function siteCarry(site: Site, at: number, readAt: number | null): Carry {
  const s = { lat: site.lat, lon: site.lon, height: site.height };
  const c = startCarry(pointOf(site.body, s, at), at, site.body.system);
  return { ...c, ...s, bodyId: site.body.id, height0: s.height, site: s.height, error: SITE_M, readAt, from: { ...c.from, steady: false } };
}

/** The direction of travel, from the reading before and the one that follows it, when the nose was still all along. */
export function trackFrom(before: Carry, after: Carry): Carry['track'] {
  const body = after.bodyId ? bodyById(after.bodyId) : null;
  if (!body || before.bodyId !== after.bodyId || before.readAt === null || !before.from.steady || before.heading === null) return null;
  const moved = groundDistance(before.from, after, body.radius);
  return moved > 200 ? { offset: wrap180(bearing(before.from, after) - before.heading), heading: before.heading } : null;
}

const sane = (n: number | null): n is number => n !== null && Number.isFinite(n) && Math.abs(n) < 1e9;

/** Metres added to the ± per metre flown on a way from readings: less the surer it is, never more than flying blind. */
export const wayDrift = (w: Way) => Math.min(BLIND_PER_METRE, DRIFT_BASE + DRIFT_PER_SIGMA * w.sigma);
const DRIFT_BASE = 1, DRIFT_PER_SIGMA = 4;

/** One telemetry frame at time `now`. Returns a new state. */
/** A way the readings showed is held this long after the last of them. */
export const STRAIGHT_MS = 5 * 60_000;
/** Readings are kept this long to fit a way to, and a few of them however old up to `STRAIGHT_MS`. */
export const SEEN_MS = 120_000;
const SEEN_MOST = 40, SEEN_KEEP = 5;
/** A way from readings is not carried on slower than this: the ship strafes and hovers. */
export const STRAIGHT_SPEED = 30;

/** The readings to fit a way to besides the newest, oldest first. */
function seenBy(before: Carry, after: Carry): Seen[] {
  if (before.ended || before.readAt === null || before.stopped) return [];
  const own: Seen = { system: before.system, bodyId: before.bodyId, at: before.readAt, lat: before.from.lat, lon: before.from.lon, height: before.from.height, point: before.fixPoint, s: before.from.flown };
  const all = [...(before.seen ?? []), own].filter((r) => r.system === after.system && after.fixAt > r.at && after.fixAt - r.at <= STRAIGHT_MS);
  return all.filter((r, i) => i >= all.length - SEEN_KEEP || after.fixAt - r.at <= SEEN_MS).slice(-SEEN_MOST);
}

/** East, north and up (metres) of a reading from another, over a body. */
function local(a: { lat: number; lon: number; height: number }, from: { lat: number; lon: number; height: number }, radius: number): V3 {
  const m = (radius + from.height) * (Math.PI / 180);
  return [wrap180(a.lon - from.lon) * m * Math.cos((from.lat * Math.PI) / 180), (a.lat - from.lat) * m, a.height - from.height];
}

/** East, north and up at a spot of a body, as a turn into the system's axes. */
function axesAt(body: Body, s: { lat: number; lon: number; height: number }, at: number): (v: V3) => V3 {
  const from = pointOf(body, s, at), d = 0.001;
  const unit = (to: Vec): V3 => { const x = to.x - from.x, y = to.y - from.y, z = to.z - from.z, l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };
  const e = unit(pointOf(body, { ...s, lon: s.lon + d }, at)), n = unit(pointOf(body, { ...s, lat: s.lat + d }, at)), u = unit(pointOf(body, { ...s, height: s.height + 100 }, at));
  return (v) => [0, 1, 2].map((i) => e[i]! * v[0] + n[i]! * v[1] + u[i]! * v[2]) as V3;
}

/** The way at the newest reading; `undefined` when the readings are too few to say anything. */
function wayFrom(seen: Seen[], after: Carry, speed: number): Carry['way'] | undefined {
  const body = after.bodyId ? bodyById(after.bodyId) : null;
  const fixes: TrackFix[] = seen.map((r) => {
    if (!body) return { s: r.s, p: [r.point.x - after.fixPoint.x, r.point.y - after.fixPoint.y, r.point.z - after.fixPoint.z] };
    // (a reading taken outside the body's zone: where that was on the body at its own time)
    return { s: r.s, p: local(r.bodyId === body.id ? r : spotOn(body, r.point, r.at), after.from, body.radius) };
  });
  fixes.push({ s: after.flown, p: [0, 0, 0] });
  const way = fitWay(fixes, speed);
  return way && { ...way, s0: after.flown, body: after.bodyId };
}

/** The way from the newest earlier reading that is about `MOVED_MS` old to this one, over the ground. */
function movedBy(seen: Seen[], after: Carry): number | null {
  if (!after.bodyId) return null;
  const from = seen.filter((r) => after.fixAt - r.at >= MOVED_MS - 400).pop();
  if (!from || from.bodyId !== after.bodyId || after.fixAt - from.at > 2 * MOVED_MS) return null;
  return groundDistance(from, after, bodyById(after.bodyId)!.radius) >= MOVED_M ? bearing(from, after) : null;
}

/** What a new reading keeps of the carry before it: the way the readings show, and where that is against the nose. */
export function learnFrom(before: Carry, after: Carry): Carry {
  const same = !before.ended && before.system === after.system;
  // (the little flown between the last frame and the reading)
  const flown = before.flown + (same && after.fixAt - before.at <= QUIET_MS ? (before.speed * Math.max(0, after.fixAt - before.at)) / 1000 : 0);
  const next: Carry = { ...after, flown, from: { ...after.from, flown } };
  const track = trackFrom(before, next);
  const tight = track && Math.abs(track.offset) <= NOSE_DEG ? { heading: track.heading, speed: before.speed } : null;
  const seen = same ? seenBy(before, next) : [];
  const fitted = wayFrom(seen, next, before.speed);
  // too little flown to say: what was known stands, in the same frame
  const way = fitted !== undefined ? fitted : same && !before.stopped && before.way?.body === next.bodyId ? before.way : null;
  const shown = movedBy(seen, next);
  const off = shown !== null && before.coupled === false && before.heading !== null && Math.abs(wrap180(shown - before.heading)) > DRIFT_OFF_DEG;
  const slid = !off ? null : before.slid && Math.abs(wrap180(shown - before.slid.course)) <= DRIFT_SAME_DEG ? before.slid : { course: shown, since: next.fixAt };
  // drifting past its nose: nothing to go over to
  const moved = slid && next.fixAt - slid.since >= MOVED_MS ? null : shown;
  const on = goingOn(before, next, way);
  // just read, the way flown is the course; the nose takes over from there (`carryOn`)
  return { ...next, ...on, ...(moved !== null && before.heading !== null && on.speed !== undefined && on.speed >= HOVER_SPEED ? { course: moved } : {}), seen, track, tight, way, moved, slid, coupled: before.coupled };
}

/**
 * A reading says where the ship is, not that it has stopped sinking or lost its way: what the last frame said of the
 * flight stands until the next one is worked in, so that nothing sent in between says level or without a course.
 */
function goingOn(before: Carry, after: Carry, way: Carry['way']): Partial<Carry> {
  if (before.ended || before.system !== after.system) return {};
  // the course a ship keeps whatever its nose does is not the reading's to change
  const held = before.straight?.held && before.bodyId === after.bodyId ? before.straight : null;
  if (before.bodyId !== after.bodyId || after.at - before.at > QUIET_MS) return { straight: held };
  const { speed, drift } = before;
  const now = way && speed >= STRAIGHT_SPEED ? along(way, 0, speed, after.bodyId) : null;
  // the readings' own course stands in where the nose says none or the ship does not follow it
  const take = now && (!after.bodyId || before.blind || before.off);
  // without a heading the readings' own climb is the newest there is
  const up = before.blind ? now?.up : undefined;
  return {
    speed, climb: up ?? before.climb, climbed: up ?? before.climbed, noClimb: up === undefined && before.noClimb,
    course: take ? now.course : before.course, drift: take && after.bodyId ? BLIND_PER_METRE : drift,
    straight: take ? now : held,
  };
}

/** The way `flown` metres after its newest reading, at `speed`, as it is sent and carried on. */
function along(way: NonNullable<Carry['way']>, flown: number, speed: number, bodyId: string | null): NonNullable<Carry['straight']> {
  const d = wayAt(way, flown, speed);
  return bodyId ? { speed, course: mod((Math.atan2(d[0], d[1]) * 180) / Math.PI, 360), up: speed * d[2] } : { speed, v: { x: speed * d[0], y: speed * d[1], z: speed * d[2] } };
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
    n.straight = n.way = null;
    n.moved = null;
    n.stopped = true;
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
  n.coupled = coupled;
  n.steadyS = !still || !coupled ? 0 : c.heading === null && c.at === c.fixAt ? SETTLE_S : c.steadyS + stepS;
  n.heading = m.heading;
  const speed0 = c.from.speed ?? n.speed;
  n.from = { ...c.from, speed: speed0, nose: c.from.nose ?? m.heading };
  // a slow turn is a turn: the straight line between its two ends is not where the nose pointed
  if (m.heading !== null && n.from.nose != null && Math.abs(wrap180(m.heading - n.from.nose)) > TRACK_HOLD_DEG) n.from.steady = false;
  if (m.coupled !== false) n.off = false;
  if (m.heading !== null) n.blind = false;
  // decoupled and still moving: the ship goes on the way it had, whatever the nose does
  const drifting = !coupled && !m.landed && n.speed >= HOVER_SPEED;
  // high up the game says neither heading nor altitude any more, while the ship flies on
  const unsaid = m.heading === null && m.altitude === null && !m.landed && n.speed >= HOVER_SPEED;
  if (m.landed || n.speed < HOVER_SPEED) (n.way = n.moved = null), (n.stopped = true);
  else if (n.way && now - c.fixAt > STRAIGHT_MS) n.way = null;
  n.flown = c.flown + (m.landed ? 0 : ((c.speed && n.calm ? (c.speed + n.speed) / 2 : n.speed) * dt));
  // what the readings show counts where the nose says nothing: in open space, decoupled, above the heights reported
  const shown = n.way && n.way.body === c.bodyId && n.speed >= STRAIGHT_SPEED && (!c.bodyId || !coupled || m.heading === null)
    ? along(n.way, n.flown - n.way.s0, n.speed, c.bodyId) : null;
  const held = c.straight?.held ? c.straight : null;
  // just lost above those heights: the course and steepness of that moment beat readings from before it
  if (held?.lost && unsaid) n.straight = held;
  else if (shown) n.straight = shown;
  else if (held && (drifting || (held.lost && unsaid))) n.straight = held;
  else if (c.bodyId && drifting && c.course !== undefined) n.straight = { speed: c.speed, course: c.course, held: true };
  // on its way up past them: it goes on the way and as steeply as it last said, with the wide ± of not knowing
  else if (c.bodyId && unsaid && c.course !== undefined && c.speed >= HOVER_SPEED && (c.climbed ?? c.climb) > 0) n.straight = { speed: c.speed, course: c.course, up: c.climbed ?? c.climb, held: true, lost: true };
  else n.straight = null;
  if (!m.landed && ((n.speed > 0.5 && n.steadyS <= 0) || !sameSpeed(n.speed, speed0))) n.from.steady = false;
  if (n.tight && (m.landed || n.steadyS < SETTLE_S || m.heading === null || Math.abs(wrap180(m.heading - n.tight.heading)) > TRACK_HOLD_DEG || !sameSpeed(n.speed, n.tight.speed))) n.tight = null;
  n.course = n.drift = undefined;
  n.climb = n.climbed = 0;
  n.noClimb = false;
  if (!m.landed && n.speed >= HOVER_SPEED) {
    // no climb from the game: what two readings showed, else it is not known
    const kept = n.straight?.lost ? Math.min(n.speed, (n.straight.up! * n.speed) / n.straight.speed) : n.straight?.up;
    const read = m.heading === null ? kept : undefined;
    // above the heights it reports the game says "climb 0" whatever the ship does: what is kept or shown counts
    const said = n.straight?.lost || (unsaid && read !== undefined) ? null : m.climb;
    const climb = n.straight?.lost ? kept! : sane(said) ? said : read ?? 0;
    n.noClimb = !sane(said) && read === undefined;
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
    // Readings a moment ago showed the way: start on it and go over to the nose. Only where the nose is known.
    if (body && n.moved != null && m.heading !== null && n.course !== undefined) {
      const nose = coupled && n.straight?.course === undefined ? n.course : m.heading;
      n.course = fadedCourse(n.moved, nose, (now - c.fixAt) / 1000 - FADE_AFTER_S);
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
      n.point = { x: n.point.x + v.x * stepS, y: n.point.y + v.y * stepS, z: n.point.z + v.z * stepS };
      // (`advance` has added the distance flown once already)
      n.error += n.speed * stepS * (wayDrift(n.way!) - 1);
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
    // the way goes out with it, turned into the system's axes: no standing still at the edge
    if (n.way && n.way.body === body.id) {
      const turned = axesAt(body, n, now);
      n.way = { ...n.way, d: turned(n.way.d), k: turned(n.way.k), body: null };
    }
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
