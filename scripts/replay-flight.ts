/**
 * How far off the carried position was, reading by reading, from a telemetry recording that holds `position` lines:
 * the formula before (`base`), the one now, and candidates beside each other. Prints distances and times only, never a
 * coordinate. Run it with scripts/replay-flight.sh.
 *
 * Sparse readings (typed): each one ends a stretch and starts the next. A dense track (the position read from the
 * game's display, about one a second): only one reading every `GIVE_S` is handed to the formula, and every reading in
 * between is what it is measured against. The display gives the camera's place, tens of metres from the ship.
 */
import { readFileSync } from 'node:fs';
import * as now from '../shared/location/carry';
import * as base from '../shared/location/carry-base.tmp';
import { motionOf } from '../electron/modules/location/motion';
import { bearing, bodyAt, bodyById, groundDistance, pointOf, wrap180, mod, rad, spotOn, type Vec } from '../shared/location/geo';

const STEP_MS = 250;
/** A stretch shorter than this says nothing about how the ship was followed. */
const FLOWN_M = 500;
/** Readings closer together than this (median) are a dense track. */
const DENSE_MS = 5000;
/** On a dense track, how often the formula is given a reading, seconds. */
const GIVE_S = Number(process.argv[3]) || 60;
/** Telemetry speed bands, m/s: how a ship follows its nose depends on how fast it is. */
const BANDS: [string, number, number][] = [['under 150 m/s', 0, 150], ['150-400 m/s', 150, 400], ['400 m/s and up', 400, Infinity]];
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
  // does what two readings teach about the nose help at all?
  { name: 'no offset', formula: { ...now, learnFrom: (b: now.Carry, a: now.Carry) => ({ ...now.learnFrom(b, a), track: null, tight: null }) } },
];

/** `off`: the mean over the readings the stretch was measured against; `end`: at the reading that ended it. */
type Result = { seconds: number; flown: number; turned: number; climbed: number; speed: number; points: number; off: number; end: number; along: number; side: number; up: number; said: number } | null;
const gaps = lines.filter((l) => l.kind === 'position').map(timeOf).map((t, i, a) => (i ? t - a[i - 1] : NaN)).slice(1);
const dense = gaps.length > 0 && [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)] < DENSE_MS;
const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const clamp = (v: number, limit: number) => Math.max(-limit, Math.min(limit, v));

function run(c: Candidate): Result[] {
  const flat = new Map<string, string>(), state = { sections: () => sections(flat) };
  let t = lines.length ? timeOf(lines[0]) : 0;
  let carry: now.Carry | null = null, lagged: number | null = null, way = 0;
  let flown = 0, turned = 0, climbed = 0, nose: number | null = null;
  const seen: { factor: number; offset: number }[] = [], results: Result[] = [];
  let factor = 1, offset = 0;
  let last: ReturnType<typeof motionOf> = null, offs: number[] = [], speeds: number[] = [], givenAt = -Infinity;
  const runTo = (to: number) => {
    // (a tick at the very moment of a line sees that line)
    while (t + STEP_MS < to) {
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
      if (m.aboard && !m.landed && m.speed !== null) speeds.push(m.speed);
      last = m;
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
    const give = !dense || at - givenAt >= GIVE_S * 1000;
    // where the formula has the ship at the reading's own moment, not at the last quarter second
    const before: now.Carry | null = carry && last && at > carry.at ? c.formula.carryOn(carry, last, at) : carry;
    const comparable = !!before && !before.ended && before.bodyId === fresh.bodyId;
    let off = 0;
    if (comparable) {
      const body = before!.bodyId ? bodyById(before!.bodyId) : null;
      const q = body ? pointOf(body, before!, at) : before!.point;
      off = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
      offs.push(off);
    }
    if (!give) continue;
    if (comparable && flown >= FLOWN_M) {
      const from = before!, body = from.bodyId ? bodyById(from.bodyId) : null;
      let along = 0, side = 0, up = 0;
      if (body) {
        const truth = spotOn(body, p, at), h = rad(way);
        const north = rad(truth.lat - from.lat) * body.radius, east = rad(wrap180(truth.lon - from.lon)) * body.radius * Math.cos(rad(truth.lat));
        along = north * Math.cos(h) + east * Math.sin(h);
        side = east * Math.cos(h) - north * Math.sin(h);
        up = truth.height - from.height;
        // what this stretch teaches the next ones: how long and which way it really was against what was carried
        const real = groundDistance(from.from, truth, body.radius), carried = groundDistance(from.from, from, body.radius);
        if (real > FLOWN_M && carried > FLOWN_M) seen.push({ factor: real / carried, offset: wrap180(bearing(from.from, truth) - bearing(from.from, from)) });
        if (c.learn && seen.length) {
          // slowly and within limits; learned on top of what is applied already
          factor = 1 + clamp(factor * (1 + (median(seen.map((s) => s.factor)) - 1) / 2) - 1, 0.1);
          offset = clamp(offset + median(seen.map((s) => s.offset)) / 2, 15);
        }
      }
      results.push({ seconds: (at - from.fixAt) / 1000, flown, turned, climbed, speed: speeds.length ? median(speeds) : 0, points: offs.length, off: offs.reduce((a, b) => a + b, 0) / offs.length, end: off, along, side, up, said: from.error });
    } else results.push(null);
    carry = before ? c.formula.learnFrom(before, fresh) : fresh;
    givenAt = at;
    flown = turned = climbed = 0;
    offs = [];
    speeds = [];
  }
  return results;
}

const all = CANDIDATES.map((c) => run(c));
const judged = all[1].map((r, i) => (r && all.every((x) => x[i]) ? i : -1)).filter((i) => i >= 0);
const cell = (v: number | string, w: number) => String(typeof v === 'number' ? Math.round(v) : v).padStart(w);
console.log(dense ? `Dense track: a reading given every ${GIVE_S} s; the columns by formula are the mean distance off over all readings between.` : 'Sparse readings: the columns by formula are the distance off at the next reading.');
console.log(`  # |     s | flown km | turns° | climb km |  m/s | ${CANDIDATES.map((c) => c.name.padStart(9)).join(' | ')} | now: end | along | side | height | said ±`);
judged.forEach((i, n) => {
  const r = all[1][i]!;
  console.log([cell(n + 1, 3), cell(r.seconds, 5), cell((r.flown / 1000).toFixed(1), 8), cell(r.turned, 6), cell((r.climbed / 1000).toFixed(1), 8), cell(r.speed, 4), ...all.map((x) => cell(x[i]!.off, 9)), cell(r.end, 8), cell(r.along, 5), cell(r.side, 6), cell(r.up, 6), cell(r.said, 6)].join(' | '));
});
if (!judged.length) console.log('No stretch with flight between two readings in this recording.');
else {
  const sum = (k: number) => judged.reduce((s, i) => s + all[k][i]!.off, 0);
  console.log(`all |       |          |        |          |      | ${CANDIDATES.map((_, k) => cell(sum(k), 9)).join(' | ')}`);
  for (const [band, low, high] of BANDS) {
    const some = judged.filter((i) => all[1][i]!.speed >= low && all[1][i]!.speed < high);
    if (some.length) console.log(`${band} (${some.length}): ${CANDIDATES.map((c, k) => `${c.name} ${Math.round(some.reduce((s, i) => s + all[k][i]!.off, 0) / some.length)}`).join(', ')}`);
  }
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

/**
 * A dense track shows where the ship really went, second by second: the nose (as it is, or following slowly) against
 * that direction, and the ground speed against the game's.
 */
function direction() {
  const LAGS = [0, 0.5, 1, 2, 4];
  const flat = new Map<string, string>(), state = { sections: () => sections(flat) };
  let t = timeOf(lines[0]);
  const lagged: (number | null)[] = LAGS.map(() => null);
  const history: { t: number; noses: (number | null)[]; ground: number | null; coupled: boolean }[] = [];
  let before: { at: number; p: Vec } | null = null;
  const found: { speed: number; factor: number; angles: number[]; offset: number; straight: boolean }[] = [];
  for (const line of lines) {
    for (; t + STEP_MS < timeOf(line); ) {
      t += STEP_MS;
      const m = motionOf(state, t, false);
      const flying = !!m?.aboard && !m.landed && m.heading !== null;
      LAGS.forEach((lag, k) => {
        const was = lagged[k];
        lagged[k] = !flying ? null : was === null || !lag ? m!.heading : mod(was + wrap180(m!.heading! - was) * (1 - Math.exp(-STEP_MS / 1000 / lag)), 360);
      });
      history.push({ t, noses: [...lagged], ground: flying && m!.speed !== null ? Math.sqrt(Math.max(0, m!.speed ** 2 - (m!.climb ?? 0) ** 2)) : null, coupled: m?.coupled !== false });
    }
    if (line.kind === 'changes') {
      if (line.full) flat.clear();
      for (const [path, [, v]] of Object.entries(line.changes as Record<string, [unknown, string | null]>)) v === null ? flat.delete(path) : flat.set(path, v);
      continue;
    }
    const at = timeOf(line), p: Vec = { x: line.x, y: line.y, z: line.z };
    const was = before;
    before = { at, p };
    if (!was || at - was.at < 500 || at - was.at > 2500) continue;
    const body = bodyAt(p, line.system || null);
    const span = history.filter((h) => h.t > was.at && h.t <= at);
    if (!body || !span.length || span.some((h) => h.ground === null || !h.coupled)) continue;
    // both ends in the body's own frame, each at its own moment
    const a = spotOn(body, was.p, was.at), b = spotOn(body, p, at);
    // the game's speed is flown at the ship's height, so the arc is measured there
    const speed = groundDistance(a, b, body.radius + b.height) / ((at - was.at) / 1000);
    const told = span.reduce((s, h) => s + h.ground!, 0) / span.length;
    if (speed < 50 || told < 50) continue;
    const went = bearing(a, b), mid = span[Math.floor(span.length / 2)];
    const turn = Math.abs(wrap180(span.at(-1)!.noses[0]! - span[0].noses[0]!));
    found.push({ speed: told, factor: speed / told, angles: mid.noses.map((n) => Math.abs(wrap180(went - n!))), offset: wrap180(went - mid.noses[0]!), straight: turn < 1 });
  }
  console.log(`\nDirection of travel against the nose, ${found.length} pairs of readings (coupled, over 50 m/s):`);
  for (const [band, low, high] of BANDS) {
    const some = found.filter((f) => f.speed >= low && f.speed < high);
    if (!some.length) continue;
    const turning = some.filter((f) => !f.straight), straight = some.filter((f) => f.straight);
    const by = (list: typeof some) => LAGS.map((lag, k) => `${lag}s ${median(list.map((f) => f.angles[k])).toFixed(1)}°`).join(', ');
    console.log(`${band}: speed flown / speed told ${median(some.map((f) => f.factor)).toFixed(3)}`);
    if (straight.length) console.log(`  nose still (${straight.length}): heading offset ${median(straight.map((f) => f.offset)).toFixed(1)}°`);
    if (turning.length) console.log(`  turning (${turning.length}), median error by how slowly the travel follows: ${by(turning)}`);
  }
}
if (dense) direction();
