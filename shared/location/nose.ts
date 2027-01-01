/**
 * Which way a ship points, by what is known, in this order:
 * 1. the game's own heading, whenever it is there and trusted (heading.ts headingToTrust): it alone, never blended;
 * 2. in open space, the camera's direction from the on-screen text (hud-view.ts `forward`), while it can be the nose;
 * 3. the way the ship moves, from its positions (track.ts, `Carry.straight`).
 * Where the ship goes is another matter (decoupled, sideways) and is never taken from the nose here. Pure.
 */
import type { Vec } from './geo';

/**
 * The camera is taken as the nose within this of the way flown, degrees. Coupled, a ship goes where it points to within
 * a few degrees and the way read off positions is a few degrees out itself; free look and outside cameras are mostly
 * much further off.
 */
export const VIEW_NEAR_DEG = 20;
/** A camera that has held still this long while the way bends towards it is the nose ahead of the way, ms. */
export const VIEW_HELD_MS = 3000;
/** Still: within this of where it was first seen to be, degrees. */
export const VIEW_STILL_DEG = 4;
/** The way has bent towards a held camera when it is this much nearer to it than it was, degrees. */
export const BENT_DEG = 5;

export type Pointing =
  | { from: 'heading'; /** compass degrees */ heading: number }
  | { from: 'view' | 'path'; /** unit vector, system frame */ dir: Vec }
  | null;

/** What is remembered between calls; start with `{}`. */
export type NoseMemory = { held?: { dir: Vec; since: number; off: number } };

const unit = (v: Vec): Vec | null => { const l = Math.hypot(v.x, v.y, v.z); return l > 1e-9 ? { x: v.x / l, y: v.y / l, z: v.z / l } : null; };
export const angleDeg = (a: Vec, b: Vec) => (Math.acos(Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y + a.z * b.z))) * 180) / Math.PI;

/**
 * `heading`: trusted, or null. `view`: the camera's direction read moments ago, or null. `velocity`: how the ship moves
 * in the system frame (`carry.straight?.v`), or null. null: nothing shows a direction; keep the one drawn before.
 */
export function pointing(m: NoseMemory, now: number, heading: number | null, view: Vec | null, velocity: Vec | null): Pointing {
  if (heading !== null) return (m.held = undefined), { from: 'heading', heading };
  const path = velocity && unit(velocity), cam = view && unit(view);
  if (!path) return (m.held = undefined), null;
  if (!cam) return (m.held = undefined), { from: 'path', dir: path };
  const off = angleDeg(cam, path);
  if (!m.held || angleDeg(m.held.dir, cam) > VIEW_STILL_DEG) m.held = { dir: cam, since: now, off };
  const bending = now - m.held.since >= VIEW_HELD_MS && m.held.off - off >= BENT_DEG && off < 90;
  return off <= VIEW_NEAR_DEG || bending ? { from: 'view', dir: cam } : { from: 'path', dir: path };
}
