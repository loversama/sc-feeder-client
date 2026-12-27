/**
 * How far off the carried position was, reading by reading, from a telemetry recording that holds `position` lines:
 * the formula before (`base`), the one now, and candidates beside each other. Prints distances and times only, never a
 * coordinate. Run it with scripts/replay-flight.sh.
 */
import { readFileSync } from 'node:fs';
import * as now from '../shared/location/carry';
import * as base from '../shared/location/carry-base.tmp';
import { motionOf } from '../electron/modules/location/motion';
import { bearing, bodyById, groundDistance, pointOf, wrap180, mod, rad, spotOn, type Vec } from '../shared/location/geo';

const STEP_MS = 250;
/** A stretch shorter than this says nothing about how the ship was followed. */
const FLOWN_M = 500;
/** Fewer stretches than this and no candidate is judged. */
const ENOUGH = 5;

type Line = Record<string, any>;
const lines: Line[] = readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((l) => l.kind === 'changes' || l.kind === 'position');
const timeOf = (l: Line) => Date.parse(l.kind === 'position' ? l.readAt : l.t);

/** `a.b[0].c` = "v" back into nested objects, as the telemetry sections. */
function sections(flat: Map<string, string>) {
  const root: Record<string, any> = {};
  for (const [path, v] of flat) {
    const keys = path.replace(/\[(\d+)\]/g, '.$1').split('.');
    let o = root;
    for (const k of keys.slice(0, -1)) o = o[k] ??= {};
    o[keys.at(-1)!] = v;
  }
  return Object.entries(root).map(([name, value]) => ({ name, value, ageMs: 0 }));
}

type Candidate = {
  name: string;
  formula: typeof now;
  /** The nose follows into the direction of travel this slowly, seconds. */
  lag?: number;
  /** Speed factor and heading offset learned from the stretches before the one judged. */
  learn?: boolean;
};
const CANDIDATES: Candidate[] = [
  { name: 'base', formula: base as unknown as typeof now },
  { name: 'now', formula: now },
  ...[0.5, 1, 2, 4].map((lag) => ({ name: `slide ${lag}s`, formula: now, lag })),
  { name: 'learned', formula: now, learn: true },
];

type Result = { seconds: number; flown: number; turned: number; climbed: number; off: number; along: number; side: number; up: number; said: number } | null;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function run(c: Candidate): Result[] {
  const flat = new Map<string, string>(), state = { sections: () => sections(flat) };
  let t = lines.length ? timeOf(lines[0]) : 0;
  let carry: now.Carry | null = null, lagged: number | null = null, way = 0;
  let flown = 0, turned = 0, climbed = 0, nose: number | null = null;
  const seen: { factor: number; offset: number }[] = [], results: Result[] = [];
  let factor = 1, offset = 0;
  const runTo = (to: number) => {
    while (t + STEP_MS <= to) {
      t += STEP_MS;
      // the game sends all the time; the recording only holds what changed, so what is there is current
      let m = motionOf(state, t, false);
      if (!m) continue;
      if (m.aboard && !m.landed) {
        flown += ((m.speed ?? 0) * STEP_MS) / 1000;
        climbed += (Math.abs(m.climb ?? 0) * STEP_MS) / 1000;
        if (m.heading !== null && nose !== null) turned += Math.abs(wrap180(m.heading - nose));
        nose = m.heading;
      }
      if (c.lag && m.heading !== null) {
        lagged = lagged === null || !m.aboard || m.landed ? m.heading : mod(lagged + wrap180(m.heading - lagged) * (1 - Math.exp(-STEP_MS / 1000 / c.lag)), 360);
        m = { ...m, heading: lagged };
      }
      if (c.learn) m = { ...m, speed: m.speed === null ? null : m.speed * factor, heading: m.heading === null ? null : mod(m.heading + offset, 360) };
      if (carry) carry = c.formula.carryOn(carry, m, t);
      way = carry?.course ?? way;
    }
  };
  for (const line of lines) {
    runTo(timeOf(line));
    if (line.kind === 'changes') {
      if (line.full) flat.clear();
      for (const [p, [, v]] of Object.entries(line.changes as Record<string, [unknown, string | null]>)) v === null ? flat.delete(p) : flat.set(p, v);
      continue;
    }
    const at = timeOf(line), p: Vec = { x: line.x, y: line.y, z: line.z };
    const fresh = c.formula.startCarry(p, at, line.system || null);
    const before: now.Carry | null = carry;
    if (before && !before.ended && before.bodyId === fresh.bodyId && flown >= FLOWN_M) {
      const body = before.bodyId ? bodyById(before.bodyId) : null;
      const q = body ? pointOf(body, before, at) : before.point;
      const off = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      let along = 0, side = 0, up = 0;
      if (body) {
        const truth = spotOn(body, p, at), h = rad(way);
        const north = rad(truth.lat - before.lat) * body.radius, east = rad(wrap180(truth.lon - before.lon)) * body.radius * Math.cos(rad(truth.lat));
        along = north * Math.cos(h) + east * Math.sin(h);
        side = east * Math.cos(h) - north * Math.sin(h);
        up = truth.height - before.height;
        // what this stretch teaches the next ones: how long and which way it really was against what was carried
        const real = groundDistance(before.from, truth, body.radius), carried = groundDistance(before.from, before, body.radius);
        if (real > FLOWN_M && carried > FLOWN_M) seen.push({ factor: real / carried, offset: wrap180(bearing(before.from, truth) - bearing(before.from, before)) });
        if (c.learn && seen.length) {
          // slowly and within limits; learned on top of what is applied already
          factor = 1 + clamp(factor * (1 + (median(seen.map((s) => s.factor)) - 1) / 2) - 1, 0.1);
          offset = clamp(offset + median(seen.map((s) => s.offset)) / 2, 15);
        }
      }
      results.push({ seconds: (at - before.fixAt) / 1000, flown, turned, climbed, off, along, side, up, said: before.error });
    } else results.push(null);
    carry = before ? c.formula.learnFrom(before, fresh) : fresh;
    flown = turned = climbed = 0;
  }
  return results;
}

const all = CANDIDATES.map((c) => run(c));
const judged = all[1].map((r, i) => (r && all.every((x) => x[i]) ? i : -1)).filter((i) => i >= 0);
const cell = (v: number | string, w: number) => String(typeof v === 'number' ? Math.round(v) : v).padStart(w);
console.log(`  # |     s | flown km | turns° | climb km | ${CANDIDATES.map((c) => c.name.padStart(9)).join(' | ')} | now: along | side | height | said ±`);
judged.forEach((i, n) => {
  const r = all[1][i]!;
  console.log([cell(n + 1, 3), cell(r.seconds, 5), cell((r.flown / 1000).toFixed(1), 8), cell(r.turned, 6), cell((r.climbed / 1000).toFixed(1), 8), ...all.map((x) => cell(x[i]!.off, 9)), cell(r.along, 10), cell(r.side, 6), cell(r.up, 6), cell(r.said, 6)].join(' | '));
});
if (!judged.length) console.log('No stretch with flight between two readings in this recording.');
else {
  const sum = (k: number) => judged.reduce((s, i) => s + all[k][i]!.off, 0);
  console.log(`all |       |          |        |          | ${CANDIDATES.map((_, k) => cell(sum(k), 9)).join(' | ')}`);
  let best = { name: '', gain: 0 };
  CANDIDATES.forEach((c, k) => {
    if (k === 1) return;
    // against what is flown now: better over all, and no single stretch clearly worse (a tenth and 50 m)
    const worse = judged.filter((i) => all[k][i]!.off > all[1][i]!.off * 1.1 + 50).length;
    const gain = sum(1) - sum(k);
    if (judged.length >= ENOUGH && gain > best.gain && !worse && k > 0) best = { name: c.name, gain };
    console.log(`${c.name}: ${judged.length < ENOUGH ? `not enough yet (${judged.length} of ${ENOUGH} stretches)` : gain > 0 && !worse ? `better by ${Math.round(gain)} m over all, none clearly worse` : `not taken (${gain > 0 ? 'better' : 'worse'} by ${Math.round(Math.abs(gain))} m over all, clearly worse on ${worse})`}`);
  });
  if (best.name) console.log(`take: ${best.name}`);
}
