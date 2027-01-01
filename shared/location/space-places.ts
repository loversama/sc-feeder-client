/**
 * What the compass can point at out in open space: the planets and moons, the stations and the gateways of a system,
 * as points in its frame. Planets, moons and stations in orbit of one are where the location data has them. The rest
 * comes from the map's rounded numbers (hundreds to tens of thousands of kilometres), so it is an estimate and never
 * pointed at from near by. Pure.
 */
import { HAND_PLACES } from '../places';
import { FRAME_TURN, GEO } from '../places/generated';
import { SURFACE_PLACES } from './data';
import { ALL_BODIES, bodyById, pointOf, rad, type Vec } from './geo';

export type SpacePlace = { id: string; name: string; at: Vec; /** From the map's rounded numbers. */ rough?: boolean };

/** Nearer than this a rounded place says nothing true about the way to it. */
export const ROUGH_NEAR_M = 100_000_000;
/** And this near to any, one stands at it. */
export const AT_M = 2000;
/** Two places within this many degrees of each other, as seen from here, are one mark. */
export const SAME_DEG = 5;

export function spacePlaces(system: string, now: number): SpacePlace[] {
  const out: SpacePlace[] = ALL_BODIES.filter((b) => b.system === system).map((b) => ({ id: b.id, name: b.name, at: b.centre }));
  const turn = FRAME_TURN[system] ?? 0;
  for (const p of HAND_PLACES) {
    if (p.system !== system || p.unplaced || p.minor) continue;
    // a Lagrange point with no station has only its own designation for a name
    if (!(p.kind === 'station' || p.kind === 'gateway' || (p.kind === 'lagrange' && p.name !== p.designation))) continue;
    // one hanging over a planet or moon: its distance from that one's middle is given
    const orbit = SURFACE_PLACES.find((row) => row[0] === p.id && !!row[5]);
    const body = orbit && bodyById(orbit[2]);
    if (orbit && body) {
      out.push({ id: p.id, name: p.name, at: pointOf(body, { lat: orbit[3], lon: orbit[4], height: orbit[5]! - body.radius }, now) });
      continue;
    }
    const g = GEO[p.id];
    if (g?.r === undefined || g.a === undefined) continue;
    const a = rad(g.a - turn);
    out.push({ id: p.id, name: p.name, at: { x: g.r * 1e9 * Math.cos(a), y: g.r * 1e9 * Math.sin(a), z: (g.z ?? 0) * 1e9 }, rough: true });
  }
  return out;
}

const far = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Seen from `from`: nearest first, without the one stood at, and only the nearest of those in one direction. */
export function placesFrom(from: Vec, places: SpacePlace[]): (SpacePlace & { distance: number })[] {
  const near = places.map((p) => ({ ...p, distance: far(from, p.at) })).filter((p) => p.distance > (p.rough ? ROUGH_NEAR_M : AT_M)).sort((a, b) => a.distance - b.distance);
  const same = Math.cos(rad(SAME_DEG));
  const dir = (p: { at: Vec; distance: number }) => [(p.at.x - from.x) / p.distance, (p.at.y - from.y) / p.distance, (p.at.z - from.z) / p.distance];
  const kept: typeof near = [];
  for (const p of near) {
    const d = dir(p);
    if (!kept.some((k) => dir(k).reduce((s, v, i) => s + v * d[i]!, 0) > same)) kept.push(p);
  }
  return kept;
}
