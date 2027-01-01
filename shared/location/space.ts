/**
 * The compass in open space: where things are as the camera sees them, and the numbers of the scale. All in the
 * system's frame (metres, its star at the origin, z at right angles to the system's plane). Pure.
 *
 * `CamDir: a b c` is the rotation Rz(c)·Ry(b)·Rx(a); the camera's right, view and up are its x, y and z. The middle
 * number alone is not the roll seen on screen: left, right, above and below come from the whole of it.
 */
import { deg, mod, rad, type Vec } from './geo';

export type Basis = { right: Vec; forward: Vec; up: Vec };

export function basisOf([a, b, c]: readonly [number, number, number]): Basis {
  const sa = Math.sin(rad(a)), ca = Math.cos(rad(a)), sb = Math.sin(rad(b)), cb = Math.cos(rad(b)), sc = Math.sin(rad(c)), cc = Math.cos(rad(c));
  return {
    right: { x: cc * cb, y: sc * cb, z: -sb },
    forward: { x: cc * sb * sa - sc * ca, y: sc * sb * sa + cc * ca, z: cb * sa },
    up: { x: cc * sb * ca + sc * sa, y: sc * sb * ca - cc * sa, z: cb * ca },
  };
}

const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a: Vec, b: Vec): Vec => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const unit = (v: Vec): Vec | null => {
  const n = Math.hypot(v.x, v.y, v.z);
  return n > 1e-9 ? { x: v.x / n, y: v.y / n, z: v.z / n } : null;
};

/** A course of movement says nothing about the roll: taken as upright in the system's plane. Null straight up or down. */
export function basisOfCourse(course: Vec): Basis | null {
  const forward = unit(course);
  const right = forward && unit(cross(forward, { x: 0, y: 0, z: 1 }));
  return right ? { forward, right, up: cross(right, forward) } : null;
}

/** Part of the way from `a` to `b` (0..1); never past `b`. */
export function toward(a: Basis, b: Basis, k: number): Basis {
  const mix = (p: Vec, q: Vec): Vec => ({ x: p.x + (q.x - p.x) * k, y: p.y + (q.y - p.y) * k, z: p.z + (q.z - p.z) * k });
  const forward = unit(mix(a.forward, b.forward));
  const right = forward && unit(cross(forward, mix(a.up, b.up)));
  // turned right round between the two: there is no way between, the new one is taken
  return forward && right ? { forward, right, up: cross(right, forward) } : b;
}

/** `az`: degrees to the right of the middle of the view (180 = behind); `el`: degrees above it. */
export type Bearing = { az: number; el: number };

/** Nearly straight above or below there is no left or right left to say. */
const POLE = 0.1;

export function seenFrom(view: Basis, from: Vec, to: Vec): Bearing {
  const d = unit({ x: to.x - from.x, y: to.y - from.y, z: to.z - from.z });
  if (!d) return { az: 0, el: 0 };
  const x = dot(d, view.right), y = dot(d, view.forward), z = dot(d, view.up);
  return { az: Math.hypot(x, y) < POLE ? 0 : deg(Math.atan2(x, y)), el: deg(Math.asin(Math.max(-1, Math.min(1, z)))) };
}

/**
 * The number of the scale: the view's direction in the system's plane, 0 toward the star, growing clockwise seen from
 * above (turning right, upright). Null looking nearly straight out of the plane, or at the star's own spot.
 */
export function planeBearing(forward: Vec, at: Vec): number | null {
  const flat = Math.hypot(forward.x, forward.y), out = Math.hypot(at.x, at.y);
  if (flat < 0.1 || out < 1) return null;
  const sx = -at.x / out, sy = -at.y / out;
  return mod(deg(Math.atan2(sy * forward.x - sx * forward.y, sx * forward.x + sy * forward.y)), 360);
}

/** 1: the numbers grow to the right; -1: upside down, they grow to the left; 0: on its side, no numbers beside the middle. */
export type Scale = 1 | -1 | 0;
/** With hysteresis: on its side below the first, out of it above the second (the up vector's part out of the plane). */
const SIDE_IN = 0.34, SIDE_OUT = 0.45;

export function scaleOf(up: Vec, was: Scale): Scale {
  return Math.abs(up.z) < (was === 0 ? SIDE_OUT : SIDE_IN) ? 0 : up.z > 0 ? 1 : -1;
}

/** "Well above or below": shown from the first, gone below the second. */
const EL_ON = 15, EL_OFF = 12;
/** Behind: from the first, until below the second. */
const BEHIND_ON = 120, BEHIND_OFF = 110;
/** Straight behind, the side last said is kept. */
const SIDE_KEPT = 165;

export type Said = { az: number; /** Whole degrees up or down, only where it is worth saying. */ el?: number; behind?: boolean };

/** What is said of one mark, calm against what was said of it before. */
export function say(b: Bearing, was?: Said): Said {
  const behind = Math.abs(b.az) > (was?.behind ? BEHIND_OFF : BEHIND_ON);
  const side = Math.abs(b.az) > SIDE_KEPT && was && Math.sign(was.az) ? Math.sign(was.az) : Math.sign(b.az);
  // never exactly 180: that would be neither side
  const az = side * Math.min(179.9, Math.abs(b.az));
  const tall = Math.abs(b.el) >= (was?.el === undefined ? EL_ON : EL_OFF);
  return { az, ...(tall ? { el: Math.round(b.el) } : {}), ...(behind ? { behind } : {}) };
}

/** "▲ 23°", "▼ 40°", "" */
export const elText = (el: number | undefined) => (el === undefined ? '' : `${el > 0 ? '▲' : '▼'} ${Math.abs(el)}°`);
