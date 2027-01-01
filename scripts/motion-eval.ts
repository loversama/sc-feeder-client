/**
 * How good the carried position is, second by second, on made-up flights with a known truth: at every second the
 * readings after it are hidden and the ship is predicted 1, 2, 5, 10 and 30 s on. The same flights and the same test
 * for the formula of a git ref (`base`) and the one in the working tree. Run it with scripts/motion-eval.sh.
 */
import * as now from '../shared/location/carry';
import * as base from '../shared/location/carry-base.tmp';
import type { Motion } from '../shared/location/carry';
import { bodyById, pointOf, rad, deg, type Vec } from '../shared/location/geo';

const STEP = 0.25, AHEAD = [1, 2, 5, 10, 30];
const T0 = Date.UTC(2026, 11, 27, 12, 0, 0);
const body = bodyById('daymar')!;

let seed = 1;
const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());

/** What is flown at second t: speed, and how the direction of travel changes. */
type Fly = {
  /** m/s along the way, by time. */
  speed(t: number): number;
  /** Degrees a second the way turns, and the climb angle in degrees. */
  turn?(t: number): number;
  pitch?(t: number): number;
  /** Nose, compass degrees less the course; default: follows with a little slip. */
  nose?(t: number): number;
  decoupled?: boolean;
  foot?: boolean;
};
type Case = { name: string; seconds: number; space?: boolean; height?: number; fly: Fly };

const between = (t: number, a: number, b: number) => t >= a && t < b;
const ramp = (t: number, from: number, to: number, a: number, b: number) => (t < a ? from : t > b ? to : from + ((to - from) * (t - a)) / (b - a));
const CASES: Case[] = [
  { name: 'space straight', seconds: 420, space: true, fly: { speed: () => 220, pitch: () => 12 } },
  { name: 'space curves', seconds: 480, space: true, fly: { speed: () => 220, turn: (t) => (between(t, 60, 90) ? 3 : between(t, 150, 210) ? -1.5 : between(t, 270, 280) ? 9 : between(t, 330, 450) ? 0.6 : 0), pitch: (t) => ramp(t, 0, 25, 100, 160) } },
  { name: 'space speeding up', seconds: 300, space: true, fly: { speed: (t) => ramp(t, 60, 1100, 30, 150), pitch: () => -8 } },
  { name: 'space braking', seconds: 300, space: true, fly: { speed: (t) => ramp(t, 1100, 40, 40, 160), pitch: () => 5 } },
  { name: 'space decoupled', seconds: 480, space: true, fly: { speed: (t) => 180 + 40 * Math.sin(t / 47), turn: (t) => (between(t, 100, 130) ? 2 : between(t, 250, 280) ? -3 : 0), pitch: (t) => ramp(t, 0, -20, 300, 340), nose: (t) => (t * 11) % 360, decoupled: true } },
  { name: 'station approach', seconds: 360, space: true, fly: { speed: (t) => (t < 60 ? 900 : Math.max(15, 900 * Math.exp(-(t - 60) / 55))), turn: (t) => (between(t, 90, 110) ? 2 : between(t, 200, 215) ? -4 : 0), pitch: (t) => ramp(t, -15, 0, 120, 200) } },
  { name: 'low over a planet', seconds: 480, height: 1500, fly: { speed: (t) => 220 + 60 * Math.sin(t / 31), turn: (t) => (between(t, 60, 80) ? 5 : between(t, 150, 200) ? -2 : between(t, 260, 268) ? 12 : between(t, 330, 420) ? 1 : 0) } },
  { name: 'planet decoupled', seconds: 360, height: 8000, fly: { speed: () => 160, turn: (t) => (between(t, 120, 150) ? 2.5 : 0), nose: (t) => (t * 7) % 360, decoupled: true } },
  { name: 'climb and dive', seconds: 480, height: 3000, fly: { speed: (t) => (between(t, 40, 200) ? 450 : 250), pitch: (t) => (between(t, 40, 200) ? ramp(t, 0, 65, 40, 60) : between(t, 260, 380) ? ramp(t, 0, -55, 260, 280) : 0), turn: (t) => (between(t, 400, 440) ? 2 : 0) } },
  { name: 'walking', seconds: 360, height: 0, fly: { foot: true, speed: (t) => (between(t, 80, 120) || between(t, 260, 280) ? 0 : 3.2 + Math.sin(t / 13)), turn: (t) => (between(t, 60, 66) ? 15 : between(t, 180, 186) ? -20 : between(t, 320, 330) ? 9 : 0) } },
];

type Sample = { t: number; p: Vec; v: Vec; lat: number; lon: number; height: number; course: number; pitch: number; speed: number; nose: number };

/** The true flight, four samples a second. In a body's own frame on a body, so the truth turns with it. */
function truth(c: Case): Sample[] {
  const out: Sample[] = [], fine = 0.05;
  let course = 70, nose = 70, lat = 5, lon = 20, height = c.height ?? 0, p: Vec = { x: body.centre.x + 40e6, y: body.centre.y + 12e6, z: body.centre.z + 3e6 };
  for (let i = 0; i <= c.seconds / fine + 1e-6; i++) {
    const t = i * fine, speed = c.fly.speed(t), pitch = c.fly.pitch?.(t) ?? 0;
    const along = speed * Math.cos(rad(pitch)), up = speed * Math.sin(rad(pitch));
    const v = { x: along * Math.sin(rad(course)), y: along * Math.cos(rad(course)), z: up };
    // coupled, the nose follows the way within a second
    nose = c.fly.nose ? c.fly.nose(t) : nose + ((((course - nose + 540) % 360) - 180) * fine) / 0.7;
    if (i % Math.round(STEP / fine) === 0) {
      out.push({ t, p: c.space ? { ...p } : pointOf(body, { lat, lon, height }, T0 + t * 1000), v, lat, lon, height, course, pitch, speed, nose: (nose + 360) % 360 });
    }
    if (c.space) p = { x: p.x + v.x * fine, y: p.y + v.y * fine, z: p.z + v.z * fine };
    else {
      const R = body.radius + height;
      lat += deg((v.y * fine) / R);
      lon += deg((v.x * fine) / (R * Math.cos(rad(lat))));
      height = Math.max(0, height + v.z * fine);
    }
    course += (c.fly.turn?.(t) ?? 0) * fine;
  }
  return out;
}

/** What the game would say of it: no heading, height or climb in open space or above 31 km, nothing at all on foot. */
function motion(c: Case, s: Sample): Motion {
  if (c.fly.foot) return { aboard: false, heading: null, speed: null, climb: null, altitude: null, landed: false, quantum: false };
  const near = !c.space && s.height < 31_000;
  return {
    aboard: true, coupled: !c.fly.decoupled, landed: false, quantum: false, speed: Math.round(s.speed),
    heading: near ? s.nose : null, altitude: near ? s.height : null, /* (the app reads a missing climb as 0) */ climb: near ? s.v.z : 0,
  };
}

type Formula = typeof now;
type Feed = { name: string; every: number; gaps?: number };
const FEEDS: Feed[] = [{ name: '1 s', every: 1 }, { name: '3 s', every: 3 }, { name: '30 s', every: 30 }, { name: '1 s, gaps 10 s', every: 1, gaps: 10 }, { name: '1 s, gaps 60 s', every: 1, gaps: 60 }];

type Score = { off: number[][]; inside: number[][]; said: number[][]; angle: number[]; knows: number; moving: number };
const empty = (): Score => ({ off: AHEAD.map(() => []), inside: AHEAD.map(() => []), said: AHEAD.map(() => []), angle: [], knows: 0, moving: 0 });

/** Where a carry has the ship, as a point in the system at that moment. */
const pointAt = (c: now.Carry, at: number): Vec => (c.bodyId ? pointOf(bodyById(c.bodyId)!, c, at) : c.point);

/** The way the formula says the ship goes, in the frame of the truth's `v`; null when it says none. */
function way(c: now.Carry, space: boolean): Vec | null {
  if (c.speed < 5 || c.ended) return null;
  if (space) return c.straight?.v ?? null;
  if (c.course === undefined) return null;
  const along = Math.sqrt(Math.max(0, c.speed ** 2 - c.climb ** 2));
  return { x: along * Math.sin(rad(c.course)), y: along * Math.cos(rad(c.course)), z: c.climb };
}
const angleOf = (a: Vec, b: Vec) => deg(Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y + a.z * b.z) / (Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z) || 1)))));

function play(f: Formula, c: Case, feed: Feed, samples: Sample[], score: Score) {
  seed = 7;
  const readings = new Map<number, Vec>();
  // a reading: a few tens of metres off, and its time not quite the picture's
  for (let t = 2; t <= c.seconds; t += feed.every) {
    const noise = [gauss(), gauss(), gauss()], late = gauss() * 0.1;
    if (feed.gaps && t % 90 >= 45 && t % 90 < 45 + feed.gaps) continue;
    const i = Math.round(t / STEP), s = samples[i]!;
    const m = c.fly.foot ? 3 : 15;
    const sv = c.space ? s.v : { x: 0, y: 0, z: 0 };
    readings.set(i, { x: s.p.x + noise[0]! * m + sv.x * late, y: s.p.y + noise[1]! * m + sv.y * late, z: s.p.z + noise[2]! * m + sv.z * late });
  }
  let carry: now.Carry | null = null;
  for (let i = 0; i < samples.length; i++) {
    const s = samples[i]!, at = T0 + s.t * 1000, m = motion(c, s);
    if (carry) carry = f.carryOn(carry, m, at);
    const p = readings.get(i);
    if (p) {
      const fresh = f.startCarry(p, at, body.system);
      carry = carry ? f.learnFrom(carry, fresh) : f.carryOn(fresh, m, at + 1);
    }
    if (!carry || i % Math.round(1 / STEP) || s.t < 8) continue;
    const w = way(carry, !!c.space);
    if (s.speed > 5) {
      score.moving++;
      if (w) (score.knows++, score.angle.push(angleOf(w, s.v)));
    }
    let ahead = carry, k = 0;
    for (let j = i + 1; j < samples.length && k < AHEAD.length; j++) {
      const n = samples[j]!, t = T0 + n.t * 1000;
      ahead = f.carryOn(ahead, motion(c, n), t);
      if (j - i !== AHEAD[k]! / STEP) continue;
      const q = pointAt(ahead, t), off = Math.hypot(q.x - n.p.x, q.y - n.p.y, q.z - n.p.z);
      if (!ahead.ended) (score.off[k]!.push(off), score.inside[k]!.push(off <= ahead.error ? 1 : 0), score.said[k]!.push(ahead.error));
      k++;
    }
  }
}

const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
const quantile = (a: number[], q: number) => (a.length ? sorted(a)[Math.min(a.length - 1, Math.floor(q * a.length))]! : NaN);
const share = (a: number[]) => (a.length ? (100 * a.reduce((s, x) => s + x, 0)) / a.length : NaN);
const m = (v: number) => (Number.isNaN(v) ? '-' : v < 10_000 ? String(Math.round(v)) : `${Math.round(v / 1000)}k`);
const cell = (v: string, w = 7) => v.padStart(w);

const wanted = process.argv[2] ?? '';
console.log('median / 90 % / worst error in metres, share inside the ± (%), median ±; direction: median and 90 % error in degrees, share of seconds with one');
for (const feed of FEEDS) {
  console.log(`\n== readings every ${feed.name}`);
  console.log(`${'case'.padEnd(20)} ${cell('', 5)} ${AHEAD.map((h) => cell(`${h} s: med/90/worst in% ±`, 34)).join(' |')} | direction`);
  for (const c of CASES.filter((x) => x.name.includes(wanted))) {
    const samples = truth(c);
    for (const [name, f] of [['base', base], ['new', now]] as const) {
      const score = empty();
      play(f as unknown as Formula, c, feed, samples, score);
      const cols = AHEAD.map((_, k) => cell(`${m(quantile(score.off[k]!, 0.5))}/${m(quantile(score.off[k]!, 0.9))}/${m(quantile(score.off[k]!, 1))} ${Math.round(share(score.inside[k]!))}% ${m(quantile(score.said[k]!, 0.5))}`, 34));
      const dir = c.fly.foot ? '-' : `${quantile(score.angle, 0.5).toFixed(1)} / ${quantile(score.angle, 0.9).toFixed(1)} (${Math.round((100 * score.knows) / score.moving)}%)`;
      console.log(`${c.name.padEnd(20)} ${cell(name, 5)} ${cols.join(' |')} | ${dir}`);
    }
  }
}
