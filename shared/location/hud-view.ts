/**
 * Where the camera looks, from the game's `CamDir: a b c` (degrees, system frame): the engine's rotation
 * Rz(c)·Ry(b)·Rx(a), the view along its +y axis. `a` is the tilt up and down, `b` the roll, `c` the turn. Pure.
 */
import { bearing, bodyAt, deg, rad, spotOn, type Vec } from './geo';

export type View = {
  /** Unit vector in the system frame. */
  forward: Vec;
  /** Compass degrees on the body one is at; null away from any, or looking straight up or down. */
  heading: number | null;
  /** Degrees above the body's horizon (null away from any) and the camera's roll. Kept, not sent anywhere. */
  pitch: number | null;
  roll: number;
};

export function forwardOf([a, b, c]: readonly [number, number, number]): Vec {
  const sa = Math.sin(rad(a)), ca = Math.cos(rad(a)), sb = Math.sin(rad(b)), sc = Math.sin(rad(c)), cc = Math.cos(rad(c));
  return { x: cc * sb * sa - sc * ca, y: sc * sb * sa + cc * ca, z: Math.cos(rad(b)) * sa };
}

export function viewOf(camDir: readonly [number, number, number], at: Vec, time: number, system: string | null): View {
  const forward = forwardOf(camDir);
  const view: View = { forward, heading: null, pitch: null, roll: camDir[1] };
  const body = bodyAt(at, system);
  if (!body) return view;
  const up = { x: at.x - body.centre.x, y: at.y - body.centre.y, z: at.z - body.centre.z };
  const r = Math.hypot(up.x, up.y, up.z) || 1;
  view.pitch = deg(Math.asin(Math.max(-1, Math.min(1, (forward.x * up.x + forward.y * up.y + forward.z * up.z) / r))));
  // the planet's turn is the same for both points, so the map's own sums give the compass direction
  if (Math.abs(view.pitch) < 85) view.heading = bearing(spotOn(body, at, time), spotOn(body, { x: at.x + forward.x * 100, y: at.y + forward.y * 100, z: at.z + forward.z * 100 }, time));
  return view;
}
