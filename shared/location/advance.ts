/**
 * The position between two messages: one rule for the app, the server and the map page, so that all three come to the
 * same place. Pure and without imports, to be copied as it is. Worked cases: advance-cases.json.
 *
 * `course` is where the ship really goes, as far as the app can tell. Without it (turning, decoupled, not known) the
 * point is held and only the ± grows. `heading` is where the nose points: for drawing the ship, never for moving it.
 */
export type Advanced = {
  /** At a planet or moon: its radius in metres with `lat`, `lon` (degrees). Absent = open space: the point never moves. */
  radius?: number;
  lat?: number;
  lon?: number;
  /** Metres above the radius. */
  alt?: number;
  heading?: number;
  /** Compass degrees the point moves along. */
  course?: number;
  /** Metres added to the ± per metre moved along `course`; 2 when not said. */
  drift?: number;
  /** m/s over everything, and the part of it upwards. */
  speed?: number;
  climb?: number;
  /** How far off the point may be, metres. */
  error: number;
  mode?: 'ship' | 'foot';
};

/** On foot telemetry says nothing about movement, m/s. */
export const WALK_SPEED = 5;

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

export function advance<T extends Advanced>(p: T, seconds: number): T {
  const dt = Math.max(0, seconds);
  if (p.mode === 'foot') return { ...p, error: p.error + WALK_SPEED * dt };
  const speed = Math.abs(p.speed ?? 0), climb = p.climb ?? 0;
  if (!p.radius || p.lat === undefined || p.lon === undefined) return { ...p, error: p.error + speed * dt };
  const ground = Math.sqrt(Math.max(0, speed * speed - climb * climb)) * dt;
  const out: T = { ...p, ...(p.alt === undefined && !climb ? {} : { alt: (p.alt ?? 0) + climb * dt }) };
  if (p.course === undefined) out.error = p.error + ground;
  else if (ground > 0.05) {
    // along the great circle, at the height the stretch began
    const d = ground / (p.radius + Math.max(0, p.alt ?? 0)), h = rad(p.course), la = rad(p.lat);
    const lat = Math.asin(Math.max(-1, Math.min(1, Math.sin(la) * Math.cos(d) + Math.cos(la) * Math.sin(d) * Math.cos(h))));
    out.lat = deg(lat);
    out.lon = wrap180(deg(rad(p.lon) + Math.atan2(Math.sin(h) * Math.sin(d) * Math.cos(la), Math.cos(d) - Math.sin(la) * Math.sin(lat))));
    out.error = p.error + ground * (p.drift ?? 2);
  }
  return out;
}

/** The way two readings a few seconds apart showed counts less the longer ago the last of them was; the nose takes over, seconds. */
export const FADE_S = 5;

/** The compass degrees to move along `seconds` after a reading: from the way flown (`course`) over to the nose. */
export function fadedCourse(course: number, nose: number, seconds: number): number {
  const w = Math.exp(-Math.max(0, seconds) / FADE_S), a = rad(course), b = rad(nose);
  return (deg(Math.atan2(w * Math.sin(a) + (1 - w) * Math.sin(b), w * Math.cos(a) + (1 - w) * Math.cos(b))) + 360) % 360;
}

/** `advance` with the course going over to `nose` on the way, in steps of a second; the result says the course at the end. */
export function advanceFading<T extends Advanced>(p: T, seconds: number, nose: number): T {
  const from = p.course;
  if (from === undefined) return advance(p, seconds);
  const dt = Math.max(0, seconds), steps = Math.max(1, Math.ceil(dt));
  let q = p;
  for (let i = 0; i < steps; i++) q = advance({ ...q, course: fadedCourse(from, nose, ((i + 0.5) * dt) / steps) }, dt / steps);
  return { ...q, course: fadedCourse(from, nose, dt) };
}
