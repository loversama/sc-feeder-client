/**
 * Which way a ship goes, from its last real readings and how far telemetry's speed says it has flown between them.
 * The speed gives the length, the readings give the direction: a straight line or a gentle bend is fitted to where the
 * readings are over the distance flown, so braking and speeding up do not matter, and readings a second apart are
 * averaged instead of each one's own error turning into a wild direction. Pure and without imports.
 *
 * The frame is the caller's: metres, any three axes at right angles (the system's, or east, north, up on a body).
 */
export type V3 = [number, number, number];
/** One reading: `s` metres flown by telemetry's speed up to it, `p` where it was. */
export type TrackFix = { s: number; p: V3 };
export type Way = {
  /** Unit vector: the way flown at the newest reading. */
  d: V3;
  /** How it bends: per metre flown, at right angles to `d`; all zero for a straight line. */
  k: V3;
  /** How far off the direction may be, radians (one standard deviation). */
  sigma: number;
};

/** A reading is this far off, metres, and its time this many seconds (which is metres at speed). */
export const READ_M = 20;
export const READ_S = 0.15;
/** Less than this flown over the readings says nothing about the way. */
const ARC_MIN_M = 60;
/** Readings further off the fitted line than this many times their own error do not belong to it. */
const RMS_MOST = 1.5;
/** How much a ship's way usually turns, radians a second: what a straight line over a long stretch may miss. */
const TURN_USUAL = 0.012;
/** The sharpest bend believed, radians a second, and how long a bend is taken to go on, seconds. */
const TURN_MOST = 0.15;
export const BEND_S = 8;
/** A direction less sure than this is none, radians. */
const SIGMA_MOST = 0.45;
const READINGS_MOST = 40;

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: V3) => Math.sqrt(dot(a, a));
const times = (a: V3, n: number): V3 => [a[0] * n, a[1] * n, a[2] * n];
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** Inverse of a symmetric 3x3 or 2x2 matrix; null when it says nothing. */
function inverse(m: number[][]): number[][] | null {
  const n = m.length, a = m.map((row, i) => [...row, ...m.map((_, j) => (i === j ? 1 : 0))]);
  for (let c = 0; c < n; c++) {
    let best = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[best]![c]!)) best = r;
    if (Math.abs(a[best]![c]!) < 1e-9) return null;
    [a[c], a[best]] = [a[best]!, a[c]!];
    const by = a[c]![c]!;
    a[c] = a[c]!.map((v) => v / by);
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = a[r]![c]!;
      a[r] = a[r]!.map((v, k) => v - f * a[c]![k]!);
    }
  }
  return a.map((row) => row.slice(n));
}

/** Least squares of p = c0 + c1 x (+ c2 x²), x the distance flown from the newest reading in units of `unit`. */
function fit(fixes: TrackFix[], s0: number, unit: number, order: 2 | 3) {
  const rows = fixes.map((f) => { const x = (f.s - s0) / unit; return order === 2 ? [1, x] : [1, x, x * x]; });
  const m = Array.from({ length: order }, (_, i) => Array.from({ length: order }, (_, j) => rows.reduce((sum, r) => sum + r[i]! * r[j]!, 0)));
  const inv = inverse(m);
  if (!inv) return null;
  const c: V3[] = [];
  for (let i = 0; i < order; i++) {
    let v: V3 = [0, 0, 0];
    for (let r = 0; r < fixes.length; r++) {
      let w = 0;
      for (let j = 0; j < order; j++) w += inv[i]![j]! * rows[r]![j]!;
      v = plus(v, times(fixes[r]!.p, w));
    }
    c.push(v);
  }
  let rss = 0;
  for (let r = 0; r < fixes.length; r++) {
    let at: V3 = [0, 0, 0];
    for (let j = 0; j < order; j++) at = plus(at, times(c[j]!, rows[r]![j]!));
    const off = plus(fixes[r]!.p, times(at, -1));
    rss += dot(off, off);
  }
  return { c, inv, rms: fixes.length > order ? Math.sqrt(rss / (3 * (fixes.length - order))) : 0 };
}

/**
 * The way at the newest of `fixes` (oldest first), flying at `speed` m/s. `undefined`: too little flown to say.
 * `null`: the readings contradict a way (turned back, stood, thrown elsewhere).
 */
export function fitWay(fixes: TrackFix[], speed: number): Way | null | undefined {
  const n = fixes.length;
  if (n < 2 || !(speed > 0)) return undefined;
  const s0 = fixes[n - 1]!.s, noise = Math.hypot(READ_M, READ_S * speed), bend = TURN_USUAL / speed;
  let best: Way | null = null, score = Infinity, enough = false;
  for (let from = n - 2; from >= Math.max(0, n - READINGS_MOST); from--) {
    const arc = s0 - fixes[from]!.s;
    if (arc < ARC_MIN_M) continue;
    enough = true;
    const some = fixes.slice(from);
    for (const order of [2, 3] as const) {
      if (order === 3 && some.length < 4) continue;
      const f = fit(some, s0, arc, order);
      if (!f || f.rms > RMS_MOST * noise) continue;
      const b = times(f.c[1]!, 1 / arc), long = size(b);
      // a metre flown moves the ship at most a metre; much less, and it did not go one way (of two readings alone
      // nothing else shows a bend, so they must agree better)
      if (long < ((globalThis as any).P?.[order === 2 ? 'lmin' : 'qmin'] ?? 0.6) || long > 1.35) continue;
      const own = (Math.max(noise, f.rms) ** 2 * f.inv[1]![1]!) / arc ** 2;
      // a straight line takes a bend for its direction at the middle of the stretch
      const missed = order === 2 ? ((bend * arc) / 2) ** 2 : ((bend * arc) / 6) ** 2;
      const variance = (own + missed) / long ** 2;
      if (variance >= score) continue;
      const d = times(b, 1 / long);
      let k: V3 = [0, 0, 0];
      if (order === 3) {
        const c = times(f.c[2]!, 2 / arc ** 2);
        k = plus(c, times(d, -dot(c, d)));
        // believed only as far as it stands out from the readings' own error
        const doubt = (4 * Math.max(noise, f.rms) ** 2 * f.inv[2]![2]!) / arc ** 4;
        const much = dot(k, k);
        k = times(k, much / (much + 3 * doubt));
        const most = TURN_MOST / speed, is = size(k);
        if (is > most) k = times(k, most / is);
      }
      score = variance;
      best = { d, k, sigma: Math.sqrt(variance) };
    }
  }
  if (!enough) return undefined;
  return best && best.sigma <= SIGMA_MOST ? best : null;
}

/** The way after `flown` more metres at `speed`: on round the bend, which is taken to ease off after `BEND_S`. */
export function wayAt(w: Way, flown: number, speed: number): V3 {
  const k = size(w.k);
  if (!k || !(speed > 0)) return w.d;
  const over = speed * BEND_S, turn = k * over * (1 - Math.exp(-Math.max(0, flown) / over));
  return plus(times(w.d, Math.cos(turn)), times(w.k, Math.sin(turn) / k));
}
