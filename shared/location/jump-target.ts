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
/** Named by the game (then nothing else is looked at) or by the route's step (else the other places still count). */
export type KnownTarget = Point & { name: string; bodyId: string; by: 'game' | 'route' };
export type Target = Point & { name: string; bodyId: string; space: boolean };
/** One place, or the two it could be, the better fit first. */
export type Prediction = { targets: Target[]; from: Point; length: number };

export const MAX_START_ERROR = 10_000;
export const MAX_LENGTH = 1_600_000;
/** The heights a jump round a body is flown at. */
const ARC_M: [number, number] = [40_000, 100_000];
/** Where the real flight went: to tell the better of two. */
const ARC_USUAL_M = 75_000;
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

/** How far off the reading a place is, in tolerances: the smaller, the better it fits. */
function misfit(body: Body, from: JumpStart, t: Target, length: number, heading: number, progress: number): number {
  const usual = t.space ? straight(body, from, t, body.radius + t.height) : groundDistance(from, t, 1) * (body.radius + ARC_USUAL_M);
  return Math.abs(length - usual) / (length * LENGTH_SHARE) + Math.abs(wrap180(courseAt(from, t, progress) - heading)) / HEADING_DEG;
}

/** The body a jump can be worked out on, from what is known of it. */
function usable(start: JumpStart | null, length: number | null): Body | null {
  const body = start?.bodyId ? bodyById(start.bodyId) : null;
  if (!body || !start || !length || !(length > 0) || !(start.error <= MAX_START_ERROR)) return null;
  return length > Math.max(MAX_LENGTH, Math.PI * (body.radius + ARC_M[1])) ? null : body;
}

/** Every listed place this jump could go to, the start's own error allowed for. */
export function couldBe({ start, length, heading, progress = 0 }: PredictInput): Target[] {
  const body = usable(start, length);
  if (!body || !start || heading === null) return [];
  return places(body).filter((p) => fits(shape(body, start, p, p.space), start, length!, heading, progress, true));
}

/** Where this jump goes: one place, or two; null when there is none, or three or more could be meant. */
export function predictJump(input: PredictInput): Prediction | null {
  const { start, length, heading, progress = 0, known } = input;
  const body = usable(start, length);
  if (!body || !start || heading === null || !length) return null;
  const from = { lat: start.lat, lon: start.lon, height: start.height };
  const farSide = (t: Target) => !t.space && groundDistance(from, t, 1) > MAX_AROUND;
  if (known) {
    const space = known.height > ARC_M[1];
    const t: Target = { name: known.name, bodyId: known.bodyId, lat: known.lat, lon: known.lon, height: known.height, space };
    if (known.bodyId === body.id && !farSide(t) && fits(shape(body, from, t, space), start, length, heading, progress, true)) return { targets: [t], from, length };
    // the game's own word: where the jump does not agree with it, nothing else is claimed
    if (known.by === 'game') return null;
  }
  const could = couldBe(input);
  if (!could.length || could.length > 2 || could.some(farSide) || !could.some((t) => fits(shape(body, from, t, t.space), start, length, heading, progress, false))) return null;
  const marker = OM_POINTS.some((om) => {
    const [min, max] = OM_RADII.map((k) => straight(body, from, om, body.radius * k));
    return fits({ ...om, min, max }, start, length, heading, progress, true);
  });
  if (marker) return null;
  const by = (t: Target) => misfit(body, start, t, length, heading, progress);
  return { targets: could.sort((a, b) => by(a) - by(b)), from, length };
}

/** What is said of it. */
export const jumpWords = (names: string[]): string => (names.length === 1 ? `Probably ${names[0]}` : names.join(' or '));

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
export type JumpEnd = Point & { name: string };
/** The jump under way: one end, or the two it could be. */
export type JumpLine = { bodyId: string; from: Point; to: JumpEnd[]; progress: number };
/** The end of a jump: its names, and where the player now is; no spot where the two left are too far apart. */
export type Arrival = { names: string[]; bodyId: string; spot: (Point & { error: number }) | null };
/** Two ends farther apart than this give no spot. */
export const BETWEEN_MAX = 100_000;
/** With two left, one this far off course goes while the other is this close. */
const DROP_DEG = HEADING_DEG;
const KEEP_DEG = 2;

function arrival(targets: Target[], altitude: number | null | undefined): Arrival {
  const [a, b] = targets as [Target, Target?];
  const names = targets.map((t) => t.name);
  const seen = typeof altitude === 'number' && altitude >= 0 && altitude < ARC_M[1] && !targets.some((t) => t.space) ? altitude : null;
  if (!b) return { names, bodyId: a.bodyId, spot: { lat: a.lat, lon: a.lon, height: seen ?? a.height, error: ARRIVAL_ERROR } };
  const apart = groundDistance(a, b, bodyById(a.bodyId)!.radius + (a.height + b.height) / 2);
  const spot = apart > BETWEEN_MAX || a.space !== b.space ? null : { ...pointAlong(a, b, 0.5), height: seen ?? (a.height + b.height) / 2, error: ARRIVAL_ERROR + apart / 2 };
  return { names, bodyId: a.bodyId, spot };
}

/** Follows one jump after another: the line while it lasts, and once, at its end, where the player now is. */
export class JumpWatch {
  #start: { at: number; position: JumpStart } | null = null;
  #jump: { prediction: Prediction | null; progress: number } | null = null;

  step(r: JumpReading): { line: JumpLine | null; arrived: Arrival | null } {
    if (r.stage !== 'travelling') {
      const jump = this.#jump;
      this.#jump = null;
      if (r.position) this.#start = { at: r.now, position: { ...r.position } };
      const targets = r.stage === 'arrived' ? jump?.prediction?.targets : null;
      if (!targets) return { line: null, arrived: null };
      this.#start = null;
      return { line: null, arrived: arrival(targets, r.altitude) };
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
    const left = (1 - jump.progress) * p.length;
    // the compass goes on deciding
    if (r.heading !== null && left > COURSE_FROM_M) {
      const near = deg(Math.atan2(this.#start?.position.error ?? 0, left));
      const off = p.targets.map((t) => Math.abs(wrap180(courseAt(p.from, t, jump.progress) - r.heading!)) - near);
      const best = Math.min(...off);
      p.targets = p.targets.filter((_, i) => off[i]! <= OFF_COURSE_DEG && !(off[i]! > DROP_DEG && best <= KEEP_DEG));
      if (!p.targets.length) {
        jump.prediction = null;
        return { line: null, arrived: null };
      }
    }
    return { line: { bodyId: p.targets[0]!.bodyId, from: p.from, to: p.targets.map(({ name, lat, lon, height }) => ({ name, lat, lon, height })), progress: jump.progress }, arrived: null };
  }
}
