/**
 * Where the camera looks, from the game's `CamDir: a b c` (degrees, system frame): the engine's rotation
 * Rz(c)·Ry(b)·Rx(a), the view along its +y axis. `a` is the tilt up and down, `b` the roll, `c` the turn. Pure.
 */
import { deg, mod, rad, type Vec } from './geo';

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

/**
 * `at`: where one stands, in the planet's turning frame and from its centre in the system's frame (null in open
 * space). The turn between the two is read off them, so the heading needs no sum of ours about the planet's turn.
 */
export function viewOf(camDir: readonly [number, number, number], at: { local: Vec; fromCentre: Vec } | null): View {
  const forward = forwardOf(camDir);
  const view: View = { forward, heading: null, pitch: null, roll: camDir[1] };
  if (!at) return view;
  const { local, fromCentre } = at;
  const turn = Math.atan2(local.y, local.x) - Math.atan2(fromCentre.y, fromCentre.x), c = Math.cos(turn), s = Math.sin(turn);
  const f = { x: c * forward.x - s * forward.y, y: s * forward.x + c * forward.y, z: forward.z };
  const lat = Math.atan2(local.z, Math.hypot(local.x, local.y)), lon = Math.atan2(local.y, local.x);
  const up = Math.cos(lat) * (Math.cos(lon) * f.x + Math.sin(lon) * f.y) + Math.sin(lat) * f.z;
  const east = -Math.sin(lon) * f.x + Math.cos(lon) * f.y;
  const north = -Math.sin(lat) * (Math.cos(lon) * f.x + Math.sin(lon) * f.y) + Math.cos(lat) * f.z;
  view.pitch = deg(Math.asin(Math.max(-1, Math.min(1, up))));
  if (Math.abs(view.pitch) < 85) view.heading = mod(deg(Math.atan2(east, north)), 360);
  return view;
}
