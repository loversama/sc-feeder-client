/**
 * Where a short jump around a planet or moon goes, worked out from the position before it, its length and the
 * heading. An estimate, never a reading: rather no claim than a wrong one. Pure.
 *
 * The game's length of such a jump is the way round the body (a great circle 40 to 100 km up), not the straight
 * line; to something hanging in space it is the straight line. The compass shows the course to the target when the
 * jump begins and keeps showing it along the way.
 */
import { SURFACE_PLACES } from './data';
import { bearing, bodyById, deg, groundDistance, rad, step, wrap180, type Body } from './geo';

export type Point = { lat: number; lon: number; height: number };
/** The position before the jump; `error` is its ± in metres. */
export type JumpStart = Point & { bodyId: string | null; error: number };
/** Named by the route's step or by the game. */
export type KnownTarget = Point & { name: string; bodyId: string };
export type Target = Point & { name: string; bodyId: string; space: boolean };
export type Prediction = { target: Target; from: Point; length: number };

export const MAX_START_ERROR = 10_000;
export const MAX_LENGTH = 1_600_000;
/** The heights a jump round a body is flown at. */
const ARC_M: [number, number] = [40_000, 100_000];
export const LENGTH_SHARE = 0.03;
export const HEADING_DEG = 4;
export const OFF_COURSE_DEG = 6;
/** Orbital markers are not in our data: somewhere in this range of body radii from the centre, on the six axes. */
const OM_RADII: [number, number] = [1.2, 1.8];
/** Near the far side of the body every direction leads there: nothing is said of a place past this angle. */
const MAX_AROUND = rad(150);
const OM_POINTS = [[90, 0], [-90, 0], [0, 0], [0, 90], [0, 180], [0, -90]].map(([lat, lon]) => ({ lat, lon }));

type Shape = { lat: number; lon: number; /** the lengths a jump there can have */ min: number; max: number };

function straight(body: Body, from: Point, to: { lat: number; lon: number }, radius: number): number {
  const a = body.radius + from.height, angle = groundDistance(from, to, 1);
  return Math.sqrt(Math.max(0, a * a + radius * radius - 2 * a * radius * Math.cos(angle)));
}

function shape(body: Body, from: Point, to: Point, space: boolean): Shape {
  if (space) {
    const d = straight(body, from, to, body.radius + to.height);
    return { lat: to.lat, lon: to.lon, min: d, max: d };
  }
  const angle = groundDistance(from, to, 1);
  return { lat: to.lat, lon: to.lon, min: angle * (body.radius + ARC_M[0]), max: angle * (body.radius + ARC_M[1]) };
}

/** `slack`: the start's own error is allowed for on top, to find everything it could also be. */
function fits(s: Shape, from: JumpStart, length: number, heading: number, progress: number, slack: boolean): boolean {
  const metres = slack ? from.error : 0;
  if (length < s.min * (1 - LENGTH_SHARE) - metres || length > s.max * (1 + LENGTH_SHARE) + metres) return false;
  const turn = HEADING_DEG + (slack ? deg(Math.atan2(from.error, length)) : 0);
  return Math.abs(wrap180(courseAt(from, s, progress) - heading)) <= turn;
}

function places(body: Body): Target[] {
  return SURFACE_PLACES.filter((p) => p[2] === body.id).map(([, name, , lat, lon, dist, ground]) => ({
    name, bodyId: body.id, lat, lon, height: dist ? dist - body.radius : (ground ?? 0), space: !!dist,
  }));
}

/** The compass course `progress` of the way along the great circle from `from` to `to`. */
export function courseAt(from: { lat: number; lon: number }, to: { lat: number; lon: number }, progress: number): number {
  return bearing(pointAlong(from, to, Math.min(progress, 0.99)), to);
}

/** The spot `progress` (0..1) of the way along the great circle. */
export function pointAlong(from: { lat: number; lon: number }, to: { lat: number; lon: number }, progress: number): { lat: number; lon: number } {
  return step(from, bearing(from, to), groundDistance(from, to, 1) * progress, 1);
}

export type PredictInput = {
  start: JumpStart | null;
  /** The whole jump, metres. */
  length: number | null;
  /** The compass as the game sends it. */
  heading: number | null;
  /** How far along the jump is, 0..1. */
  progress?: number;
  known?: KnownTarget | null;
};

/** The one place this jump goes to; null when there is none, or more than one could be meant. */
export function predictJump({ start, length, heading, progress = 0, known }: PredictInput): Prediction | null {
  const body = start?.bodyId ? bodyById(start.bodyId) : null;
  if (!body || !start || heading === null || !length || !(length > 0) || !(start.error <= MAX_START_ERROR)) return null;
  if (length > Math.max(MAX_LENGTH, Math.PI * (body.radius + ARC_M[1]))) return null;
  const from = { lat: start.lat, lon: start.lon, height: start.height };
  const claim = (target: Target): Prediction => ({ target, from, length });
  // A named target is the only one looked at: where the jump does not agree with it, nothing is said.
  if (known) {
    if (known.bodyId !== body.id) return null;
    const space = known.height > ARC_M[1];
    if (!space && groundDistance(from, known, 1) > MAX_AROUND) return null;
    return fits(shape(body, from, known, space), start, length, heading, progress, true) ? claim({ ...known, space }) : null;
  }
  const could = places(body).filter((p) => fits(shape(body, from, p, p.space), start, length, heading, progress, true));
  if (could.length !== 1 || (!could[0].space && groundDistance(from, could[0], 1) > MAX_AROUND) || !fits(shape(body, from, could[0], could[0].space), start, length, heading, progress, false)) return null;
  const marker = OM_POINTS.some((om) => {
    const [min, max] = OM_RADII.map((k) => straight(body, from, om, body.radius * k));
    return fits({ ...om, min, max }, start, length, heading, progress, true);
  });
  return marker ? null : claim(could[0]);
}

/** A position this far off at the most after the jump, until the real reading (to be measured). */
export const ARRIVAL_ERROR = 20_000;
/** The position seen before the jump counts for this long. */
const FRESH_MS = 10_000;
/** Nearer the target than this the course turns too fast to say anything. */
const COURSE_FROM_M = 100_000;

export type JumpReading = {
  now: number;
  /** shared/telemetry/trip.ts: the trip's stage, metres left and share done (null: its start was not seen). */
  stage: string | null;
  distance: number | null;
  progress: number | null;
  /** The compass as sent, also during the jump. */
  heading: number | null;
  altitude?: number | null;
  position: JumpStart | null;
  known?: KnownTarget | null;
};
export type JumpLine = { name: string; bodyId: string; from: Point; to: Point; progress: number };
export type Arrival = { name: string; bodyId: string; lat: number; lon: number; height: number; error: number };

/** Follows one jump after another: the line while it lasts, and once, at its end, where the player now is. */
export class JumpWatch {
  #start: { at: number; position: JumpStart } | null = null;
  #jump: { prediction: Prediction | null; progress: number } | null = null;

  step(r: JumpReading): { line: JumpLine | null; arrived: Arrival | null } {
    if (r.stage !== 'travelling') {
      const jump = this.#jump;
      this.#jump = null;
      if (r.position) this.#start = { at: r.now, position: { ...r.position } };
      const to = r.stage === 'arrived' ? jump?.prediction?.target : null;
      if (!to) return { line: null, arrived: null };
      this.#start = null;
      const height = typeof r.altitude === 'number' && r.altitude >= 0 && r.altitude < ARC_M[1] && !to.space ? r.altitude : to.height;
      return { line: null, arrived: { name: to.name, bodyId: to.bodyId, lat: to.lat, lon: to.lon, height, error: ARRIVAL_ERROR } };
    }
    const progress = r.progress;
    // decided once, as soon as there is all it takes: what was unclear then stays unclear
    if (!this.#jump && progress !== null && r.distance !== null && progress < 0.9 && r.heading !== null) {
      const start = this.#start && r.now - this.#start.at <= FRESH_MS ? this.#start.position : null;
      const prediction = predictJump({ start, length: r.distance / (1 - progress), heading: r.heading, progress, known: r.known });
      this.#jump = { prediction, progress };
    }
    const jump = this.#jump, p = jump?.prediction;
    if (!jump || !p) return { line: null, arrived: null };
    if (progress !== null) jump.progress = progress;
    if (r.heading !== null && (1 - jump.progress) * p.length > COURSE_FROM_M && Math.abs(wrap180(courseAt(p.from, p.target, jump.progress) - r.heading)) > OFF_COURSE_DEG) {
      jump.prediction = null;
      return { line: null, arrived: null };
    }
    const { name, bodyId, lat, lon, height } = p.target;
    return { line: { name, bodyId, from: p.from, to: { lat, lon, height }, progress: jump.progress }, arrived: null };
  }
}
