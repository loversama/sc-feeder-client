/**
 * From a /showlocation line to a spot on a body. Pure functions.
 *
 * The game answers in metres in the star system's frame, and planets and moons turn under it, so the latitude and
 * longitude depend on the time of the reading. The turning formula is the website's utils/places/time.ts (bodyTurn);
 * longitude is atan2(y, x) in the body's own frame, as in its GEO.
 */
import { BODIES, SURFACE_PLACES, type BodyRow } from './data';

export type Vec = { x: number; y: number; z: number };
export type Body = {
  id: string; name: string; system: string; centre: Vec;
  radius: number; zone: number; hours: number; turn: number; sunLon: number; sunDec: number;
};
export type Spot = { lat: number; lon: number; height: number };

const toBody = (r: BodyRow): Body => ({
  id: r[0], name: r[1], system: r[2], centre: { x: r[3], y: r[4], z: r[5] },
  radius: r[6], zone: r[7], hours: r[8], turn: r[9], sunLon: r[10], sunDec: r[11],
});
export const ALL_BODIES: readonly Body[] = BODIES.map(toBody);
export const bodyById = (id: string): Body | null => ALL_BODIES.find((b) => b.id === id) ?? null;

const EPOCH = Date.UTC(2020, 0, 1);
export const mod = (a: number, n: number) => ((a % n) + n) % n;
export const wrap180 = (a: number) => mod(a + 180, 360) - 180;
export const rad = (d: number) => (d * Math.PI) / 180;
export const deg = (r: number) => (r * 180) / Math.PI;

/** How far the body has turned (the formula's "hour angle"), degrees 0-360. */
export function turnAngle(body: Body, at: number): number {
  const cycles = body.hours > 0 ? (at - EPOCH) / 86_400_000 / (body.hours / 24) : 0;
  return mod(360 - mod(cycles, 1) * 360 - body.turn, 360);
}

/** The whole clipboard text must be the game's line; anything else is null. */
const NUM = '(-?\\d{1,15}(?:\\.\\d{1,12})?(?:[eE][+-]?\\d{1,3})?)';
const LINE = new RegExp(`^Coordinates:\\s*x:\\s*${NUM}\\s+y:\\s*${NUM}\\s+z:\\s*${NUM}\\s*$`);

export function parseShowLocation(text: string): Vec | null {
  if (!text || text.length > 200) return null;
  const m = LINE.exec(text);
  if (!m) return null;
  const v = { x: Number(m[1]), y: Number(m[2]), z: Number(m[3]) };
  return Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z) ? v : null;
}

/**
 * The planet or moon whose space the point is in (null: open space). The systems' coordinates overlap (each has its
 * star at 0), so `system` narrows the search when known.
 */
export function bodyAt(p: Vec, system?: string | null): Body | null {
  let best: Body | null = null, score = Infinity;
  for (const b of ALL_BODIES) {
    if (system && b.system !== system) continue;
    const d = Math.hypot(p.x - b.centre.x, p.y - b.centre.y, p.z - b.centre.z);
    if (d <= b.zone && d / b.radius < score) { best = b; score = d / b.radius; }
  }
  return best;
}

/** Where that point of the system is on the body at time `at`. */
export function spotOn(body: Body, p: Vec, at: number): Spot {
  const x = p.x - body.centre.x, y = p.y - body.centre.y, z = p.z - body.centre.z;
  const r = Math.hypot(x, y, z);
  return {
    lat: deg(Math.asin(Math.max(-1, Math.min(1, z / (r || 1))))),
    lon: wrap180(deg(Math.atan2(y, x)) - 90 + turnAngle(body, at)),
    height: r - body.radius,
  };
}

/** The other way round (for tests and for checking against the map). */
export function pointOf(body: Body, s: Spot, at: number): Vec {
  const a = rad(s.lon + 90 - turnAngle(body, at)), r = body.radius + s.height, flat = r * Math.cos(rad(s.lat));
  return { x: body.centre.x + flat * Math.cos(a), y: body.centre.y + flat * Math.sin(a), z: body.centre.z + r * Math.sin(rad(s.lat)) };
}

type LatLon = { lat: number; lon: number };

/** Distance along the ground, metres, on a ball of the given radius. */
export function groundDistance(a: LatLon, b: LatLon, radius: number): number {
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * radius * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A spot with no height of its own is taken to be level with the other one below this, and at the radius above it. */
export const LEVEL_M = 5000;

/**
 * The straight line from a to b, metres, which is what the game's own markers count. `b` without a height (or with 0
 * far down inside the radius, where 0 only says "not known": Delamar is no ball) is taken as level with `a`.
 */
export function straightDistance(a: LatLon & { height: number }, b: LatLon & { height?: number }, radius: number): number {
  const known = b.height !== undefined && !(b.height === 0 && a.height < -LEVEL_M);
  const ra = radius + a.height, rb = radius + (known ? b.height! : a.height < LEVEL_M ? a.height : 0);
  return Math.hypot(ra - rb, 2 * Math.sqrt(ra * rb) * Math.sin(groundDistance(a, b, 1) / 2));
}

/** Compass bearing from a to b: 0 = north, 90 = east. */
export function bearing(a: LatLon, b: LatLon): number {
  const dLon = rad(b.lon - a.lon), la = rad(a.lat), lb = rad(b.lat);
  return mod(deg(Math.atan2(Math.sin(dLon) * Math.cos(lb), Math.cos(la) * Math.sin(lb) - Math.sin(la) * Math.cos(lb) * Math.cos(dLon))), 360);
}

/** `metres` along the ground from `from`, starting in compass direction `heading`. */
export function step(from: LatLon, heading: number, metres: number, radius: number): LatLon {
  const d = metres / radius, h = rad(heading), la = rad(from.lat);
  const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(h))));
  const lon = rad(from.lon) + Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat));
  return { lat: deg(lat), lon: wrap180(deg(lon)) };
}

const HEIGHTS = new Map(SURFACE_PLACES.flatMap(([id, , , , , , h]) => (h === undefined ? [] : [[id, h] as const])));
/** A listed place's height above its body's radius, where StarMap says it. */
export const placeHeight = (id: string | undefined): number | undefined => (id ? HEIGHTS.get(id) : undefined);

export type NearPlace = { id: string; name: string; distance: number; bearing: number };

/** The listed places on that body, nearest first, with the way there. Stations hanging far overhead are not "near". */
export function placesNear(body: Body, s: Spot): NearPlace[] {
  const out: NearPlace[] = [];
  for (const [id, name, on, lat, lon, dist, ground] of SURFACE_PLACES) {
    if (on !== body.id) continue;
    const height = dist ? dist - body.radius : ground;
    out.push({ id, name, distance: straightDistance(s, { lat, lon, height }, body.radius), bearing: bearing(s, { lat, lon }) });
  }
  return out.sort((a, b) => a.distance - b.distance);
}

export const nearestPlace = (body: Body, s: Spot): NearPlace | null => placesNear(body, s)[0] ?? null;

export type Site = { id: string; name: string; body: Body; lat: number; lon: number; height: number };

/** How near a reading must be to a site, and how near its height, to count as taken there without its name. */
export const AT_SITE_M = 1500;
export const AT_SITE_UP_M = 100;

/** The one listed place of `body` that a reading on the ground was taken at; null when none or more than one is near. */
export function siteAt(body: Body, s: Spot): Site | null {
  const near = SURFACE_PLACES.filter(([, , on, lat, lon]) => on === body.id && groundDistance(s, { lat, lon }, body.radius) <= AT_SITE_M);
  if (near.length !== 1) return null;
  const [id, name, , lat, lon, dist, ground] = near[0];
  // as `siteNamed`: what does not hang above the ground has its ground height, where known
  const height = dist ? dist - body.radius : (ground ?? 0);
  return Math.abs(height - s.height) <= AT_SITE_UP_M ? { id, name, body, lat, lon, height } : null;
}

/** Names that say what kind of place it is, not which one. */
const ANY_OF_A_KIND = new Set(['privateproperty', 'derelictoutpost']);

/** The listed place the game names, in that system; `names` from the outermost to the innermost. A name that fits more than one place fits none. */
export function siteNamed(names: string[], system: string | null): Site | null {
  // however the game writes it: capitals, which apostrophe, spaces
  const plain = (s: string) => s.toLowerCase().replace(/['\u2019\u2018`\u00b4\s]/g, '');
  for (let i = names.length - 1; i >= 0; i--) {
    const wanted = plain(names[i]);
    if (ANY_OF_A_KIND.has(wanted)) continue;
    const found = SURFACE_PLACES.filter(([, name, on]) => plain(name) === wanted && (!system || bodyById(on)?.system === system));
    const body = found.length === 1 ? bodyById(found[0][2]) : null;
    if (!body) continue;
    const [id, name, , lat, lon, dist, height] = found[0];
    return { id, name, body, lat, lon, height: dist ? dist - body.radius : (height ?? 0) };
  }
  return null;
}
