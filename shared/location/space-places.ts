/**
 * What the compass can point at beyond people and marks: the planets, moons, jump gates and stations of a system, as
 * points in its frame, and which of them belong on it from where one is. Planets, moons and stations in orbit of one
 * are where the location data has them; gates to 100 km; the rest comes from the map's rounded numbers (hundreds to
 * tens of thousands of kilometres). Pure.
 */
import { HAND_PLACES } from '../places';
import { FRAME_TURN, GEO } from '../places/generated';
import { SURFACE_PLACES } from './data';
import { ALL_BODIES, bodyById, pointOf, rad, type Vec } from './geo';

export type SpaceKind = 'planet' | 'moon' | 'gate' | 'station';
export type SpacePlace = {
  id: string; name: string; kind: SpaceKind; at: Vec;
  /** A moon's planet. */
  parent?: string;
  /** A rounded position: its distance is written with "~". */
  rough?: boolean;
  /** Nearer than this the position says nothing true about the way there. */
  blur: number;
};

/** For a place from the map's rounded numbers. */
export const ROUGH_NEAR_M = 100_000_000;
/** For a jump gate, known to 100 km. */
export const GATE_NEAR_M = 1_000_000;
/** And this near to any, one stands at it. */
export const AT_M = 2000;
/** Two stations within this many degrees of each other, as seen from here, are one mark. */
export const SAME_DEG = 5;

/** The jump gates, kilometres from the star, from the game files, rounded to 100 km, in the map's frame. */
const GATES: Record<string, [number, number, number]> = {
  'stanton-pyro-gateway': [3_310_500, -27_979_400, -2_676_300],
  'stanton-nyx-gateway': [-62_284_200, 23_467_600, 20_198_400],
  'stanton-terra-gateway': [51_118_200, -5_270_000, -4_339_500],
  'pyro-stanton-gateway': [-37_609_200, 37_435_700, 0],
  'pyro-nyx-gateway': [32_994_000, -38_151_700, 0],
  'nyx-stanton-gateway': [-13_499_900, -23_382_700, 0],
  'nyx-pyro-gateway': [-12_000_000, 20_784_600, 0],
};

const far = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const listed = new Map(HAND_PLACES.map((p) => [p.id, p]));

export function spacePlaces(system: string, now: number): SpacePlace[] {
  const out: SpacePlace[] = ALL_BODIES.filter((b) => b.system === system).map((b) => {
    const p = listed.get(b.id);
    // an asteroid with a town on it is somewhere one goes, like a station
    const kind = p?.kind === 'planet' || p?.kind === 'moon' ? p.kind : 'station';
    return { id: b.id, name: b.name, kind, at: b.centre, blur: AT_M, ...(kind === 'moon' ? { parent: p!.parent } : {}) };
  });
  // the map's frame is turned against the one positions are read in (Pyro's)
  const turn = rad(-(FRAME_TURN[system] ?? 0));
  const turned = (x: number, y: number, z: number): Vec => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn), z });
  for (const p of HAND_PLACES) {
    if (p.system !== system || p.unplaced || p.minor) continue;
    // a Lagrange point with no station has only its own designation for a name
    if (!(p.kind === 'station' || p.kind === 'gateway' || (p.kind === 'lagrange' && p.name !== p.designation))) continue;
    const gate = GATES[p.id];
    if (gate) {
      out.push({ id: p.id, name: p.name, kind: 'gate', at: turned(gate[0] * 1000, gate[1] * 1000, gate[2] * 1000), rough: true, blur: GATE_NEAR_M });
      continue;
    }
    const kind = p.kind === 'gateway' ? 'gate' : 'station';
    // one hanging over a planet or moon: its distance from that one's middle is given
    const orbit = SURFACE_PLACES.find((row) => row[0] === p.id && !!row[5]);
    const body = orbit && bodyById(orbit[2]);
    if (orbit && body) {
      out.push({ id: p.id, name: p.name, kind, at: pointOf(body, { lat: orbit[3], lon: orbit[4], height: orbit[5]! - body.radius }, now), blur: AT_M });
      continue;
    }
    const g = GEO[p.id];
    if (g?.r === undefined || g.a === undefined) continue;
    const a = rad(g.a);
    out.push({ id: p.id, name: p.name, kind, at: turned(g.r * 1e9 * Math.cos(a), g.r * 1e9 * Math.sin(a), (g.z ?? 0) * 1e9), rough: true, blur: ROUGH_NEAR_M });
  }
  return out;
}

/** The nearest stations seen from `from`: without the one stood at, and only the nearest of those in one direction. */
export function placesFrom(from: Vec, places: SpacePlace[]): (SpacePlace & { distance: number })[] {
  const near = places.map((p) => ({ ...p, distance: far(from, p.at) })).filter((p) => p.distance > p.blur).sort((a, b) => a.distance - b.distance);
  const same = Math.cos(rad(SAME_DEG));
  const dir = (p: { at: Vec; distance: number }) => [(p.at.x - from.x) / p.distance, (p.at.y - from.y) / p.distance, (p.at.z - from.z) / p.distance];
  const kept: typeof near = [];
  for (const p of near) {
    const d = dir(p);
    if (!kept.some((k) => dir(k).reduce((s, v, i) => s + v * d[i]!, 0) > same)) kept.push(p);
  }
  return kept;
}

/** Near a planet: within twice the way to its farthest moon, and never less than this. */
export const NEAR_PLANET_M = 200_000_000;
export const NEAR_MOONS = 2;
/** And no longer near it only this much farther out. */
export const LEAVE_PLANET = 1.25;

export function planetReach(places: SpacePlace[], planet: SpacePlace): number {
  return Math.max(NEAR_PLANET_M, ...places.filter((m) => m.parent === planet.id).map((m) => NEAR_MOONS * far(m.at, planet.at)));
}

/** The planet one is near out in space; `was` is kept until one is clearly away from it. */
export function nearPlanet(places: SpacePlace[], from: Vec, was: string | null): string | null {
  const planets = places.filter((p) => p.kind === 'planet');
  const held = planets.find((p) => p.id === was);
  if (held && far(from, held.at) <= LEAVE_PLANET * planetReach(places, held)) return held.id;
  return planets.filter((p) => far(from, p.at) <= planetReach(places, p)).sort((a, b) => far(from, a.at) - far(from, b.at))[0]?.id ?? null;
}

/** The planet a planet or moon belongs to; null for anything else. */
export function planetOf(bodyId: string): string | null {
  const p = listed.get(bodyId);
  return p?.kind === 'planet' ? p.id : p?.kind === 'moon' ? p.parent! : null;
}

/**
 * What is always on the compass out there. Far from any planet: the planets and jump gates. Near one: it, all its
 * moons and the gates, and a planet the route goes to. `underfoot`: the planet or moon one is on, not a mark.
 */
export function defaultPlaces(places: SpacePlace[], planet: string | null, underfoot: string | null = null, routed: string | undefined = undefined): SpacePlace[] {
  return places.filter((p) => p.id !== underfoot && (p.kind === 'gate'
    || (p.kind === 'planet' && (!planet || p.id === planet || p.name.toLowerCase() === routed?.toLowerCase()))
    || (p.kind === 'moon' && !!planet && p.parent === planet)));
}

/** High up over a planet or moon the compass shows what is in the sky instead of the places on the ground. */
export const HIGH_M = 30_000;
export const LOW_M = 25_000;

/** Counted above the highest listed place on that body: Crusader's towns float 88 km up. */
export function highUp(bodyId: string, height: number, was: boolean): boolean {
  const floor = Math.max(0, ...SURFACE_PLACES.filter((row) => row[2] === bodyId && !row[5]).map((row) => row[6] ?? 0));
  return height > floor + (was ? LOW_M : HIGH_M);
}
