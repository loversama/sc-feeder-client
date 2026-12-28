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
/**
 * One place, the two it could be (the better fit first), one place or an orbital marker (`marker`), or, of three and
 * more close together, "near" the best of them (`near`: how far the others lie from it, metres).
 */
export type Prediction = { targets: Target[]; marker: boolean; near?: number; from: Point; length: number };
/** Three and more this close to the best one are one spot to go near. */
export const CLUSTER_M = 15_000;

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

type LatLon = { lat: number; lon: number };
/** Everything this jump could still be, from the position before it. `sure`: the places that fit without allowing for its error. */
type Open = { places: Target[]; markers: LatLon[]; sure: Target[]; from: Point; length: number };

function openFor(input: PredictInput): Open | null {
  const { start, length, heading, progress = 0, known } = input;
  const body = usable(start, length);
  if (!body || !start || heading === null || !length) return null;
  const from = { lat: start.lat, lon: start.lon, height: start.height };
  const farSide = (t: Target) => !t.space && groundDistance(from, t, 1) > MAX_AROUND;
  if (known) {
    const space = known.height > ARC_M[1];
    const t: Target = { name: known.name, bodyId: known.bodyId, lat: known.lat, lon: known.lon, height: known.height, space };
    if (known.bodyId === body.id && !farSide(t) && fits(shape(body, from, t, space), start, length, heading, progress, true)) return { places: [t], markers: [], sure: [t], from, length };
    // the game's own word: where the jump does not agree with it, nothing else is claimed
    if (known.by === 'game') return null;
  }
  const by = (t: Target) => misfit(body, start, t, length, heading, progress);
  const places = couldBe(input).sort((a, b) => by(a) - by(b));
  if (!places.length || places.some(farSide)) return null;
  const markers = OM_POINTS.filter((om) => {
    const [min, max] = OM_RADII.map((k) => straight(body, from, om, body.radius * k));
    return fits({ ...om, min, max }, start, length, heading, progress, true);
  });
  return { places, markers, sure: places.filter((t) => fits(shape(body, from, t, t.space), start, length, heading, progress, false)), from, length };
}

/** What can be said while this much is open: at three or more only "near", and only for a close cluster; never a marker alone. */
function claim({ places, markers, sure, from, length }: Open): Prediction | null {
  if (!places.length || !places.some((t) => sure.includes(t))) return null;
  if (places.length + markers.length > 2) {
    const best = places[0]!, radius = bodyById(best.bodyId)!.radius;
    const spread = Math.max(...places.map((t) => groundDistance(best, t, radius)));
    return markers.length || places.length < 3 || spread > CLUSTER_M || places.some((t) => t.space) ? null : { targets: [best], marker: false, near: spread, from, length };
  }
  return { targets: places, marker: markers.length > 0, from, length };
}

/** Where this jump goes, as far as the first look tells. */
export function predictJump(input: PredictInput): Prediction | null {
  const open = openFor(input);
  return open && claim(open);
}

/** What is said of it. */
export function jumpWords(names: string[], marker = false, near = false): string {
  if (near) return `Near ${names[0]}`;
  if (marker) return `${names[0]} or an orbital marker`;
  return names.length === 1 ? `Probably ${names[0]}` : names.join(' or ');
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
export type JumpEnd = Point & { name: string };
/** The jump under way: one end, or the two it could be. `alt`: its height as the game says it. */
export type JumpLine = { bodyId: string; from: Point; to: JumpEnd[]; marker: boolean; near: boolean; progress: number; alt: number | null };
/** The end of a jump: what it could have been, and where the player now is; no spot where that cannot be said. */
export type Arrival = { names: string[]; marker: boolean; near: boolean; bodyId: string; spot: (Point & { error: number }) | null };
/** Two ends farther apart than this give no spot. */
export const BETWEEN_MAX = 100_000;
/** One this far off course goes while another is this close. */
const DROP_DEG = HEADING_DEG;
const KEEP_DEG = 2;

const height = (altitude: number | null | undefined): number | null => (typeof altitude === 'number' && altitude >= 0 && altitude < 200_000 ? altitude : null);

function arrival({ targets, marker, near }: Prediction, altitude: number | null | undefined): Arrival {
  const [a, b] = targets as [Target, Target?];
  const out = { names: targets.map((t) => t.name), marker, near: near !== undefined, bodyId: a.bodyId };
  const seen = !targets.some((t) => t.space) && (height(altitude) ?? Infinity) < ARC_M[1] ? height(altitude) : null;
  if (marker) return { ...out, spot: null };
  if (!b) return { ...out, spot: { lat: a.lat, lon: a.lon, height: seen ?? a.height, error: ARRIVAL_ERROR + (near ?? 0) } };
  const apart = groundDistance(a, b, bodyById(a.bodyId)!.radius + (a.height + b.height) / 2);
  const spot = apart > BETWEEN_MAX || a.space !== b.space ? null : { ...pointAlong(a, b, 0.5), height: seen ?? (a.height + b.height) / 2, error: ARRIVAL_ERROR + apart / 2 };
  return { ...out, spot };
}

/** Follows one jump after another: the line while it lasts, and once, at its end, where the player now is. */
export class JumpWatch {
  #start: { at: number; position: JumpStart } | null = null;
  #jump: { open: Open | null; progress: number } | null = null;

  step(r: JumpReading): { line: JumpLine | null; arrived: Arrival | null } {
    if (r.stage !== 'travelling') {
      const jump = this.#jump;
      this.#jump = null;
      if (r.position) this.#start = { at: r.now, position: { ...r.position } };
      const said = r.stage === 'arrived' && jump?.open ? claim(jump.open) : null;
      if (!said) return { line: null, arrived: null };
      this.#start = null;
      return { line: null, arrived: arrival(said, r.altitude) };
    }
    const progress = r.progress;
    // what it could be is taken once, as soon as there is all it takes; from then on things are only ruled out
    if (!this.#jump && progress !== null && r.distance !== null && progress < 0.9 && r.heading !== null) {
      const start = this.#start && r.now - this.#start.at <= FRESH_MS ? this.#start.position : null;
      this.#jump = { open: openFor({ start, length: r.distance / (1 - progress), heading: r.heading, progress, known: r.known }), progress };
    }
    const jump = this.#jump, open = jump?.open;
    if (!jump || !open) return { line: null, arrived: null };
    if (progress !== null) jump.progress = progress;
    const left = (1 - jump.progress) * open.length;
    // the compass goes on deciding
    if (r.heading !== null && left > COURSE_FROM_M) {
      const near = deg(Math.atan2(this.#start?.position.error ?? 0, left));
      const off = (to: LatLon) => Math.abs(wrap180(courseAt(open.from, to, jump.progress) - r.heading!)) - near;
      const best = Math.min(...[...open.places, ...open.markers].map(off));
      const stays = (to: LatLon) => off(to) <= OFF_COURSE_DEG && !(off(to) > DROP_DEG && best <= KEEP_DEG);
      open.places = open.places.filter(stays);
      open.markers = open.markers.filter(stays);
    }
    const said = claim(open);
    if (!said) return { line: null, arrived: null };
    const to = said.targets.map(({ name, lat, lon, height }) => ({ name, lat, lon, height }));
    return { line: { bodyId: said.targets[0]!.bodyId, from: said.from, to, marker: said.marker, near: said.near !== undefined, progress: jump.progress, alt: height(r.altitude) }, arrived: null };
  }
}
