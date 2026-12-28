import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import session from '../telemetry/fixtures/session.json';
import { encodeFull } from '../telemetry/full-frame';
import { decodeLocal } from '../../electron/modules/telemetry/local-schema';
import { LocalTelemetry } from '../../electron/modules/telemetry/local-telemetry';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import { buildShip, type Obj, type Ship } from '../../shared/telemetry/live-model';
import type { TripStage } from '../../shared/telemetry/trip';
import { shieldLevels, stepSituation, type Situation, type SituationState } from '../../shared/telemetry/situation';

const OK = 'ANNUNCIATOR_STATE_NOMINAL';
const POWER = { powerplants: true, engines: true, weapons: true, shield_generators: true, shield_emitters: true, coolers: true, life_support: true };
type Over = { mode?: string; level?: number; faces?: number[]; hull?: number; power?: Obj; lamps?: Obj; gear?: string; name?: string; alt?: number };
const ship = (o: Over = {}): Ship =>
  buildShip({
    class_name: 'RSI_Constellation_Andromeda', name: o.name ?? 'RSI_Constellation_Andromeda_1', health: o.hull ?? 1,
    master_mode: { mode: `VEHICLE_MASTER_MODE_${o.mode ?? 'SCM'}` },
    shields: { level: o.level ?? 1, faces: o.faces ?? [1, 1, 1, 1] },
    power: { ...POWER, ...o.power }, annunciators: { hit: OK, misl: OK, ...o.lamps },
    flight: { instruments: { speed: 200, ...(o.alt === undefined ? {} : { radar_altitude: o.alt }) }, state: { gear: `DEPLOYMENT_STATE_${o.gear ?? 'RETRACTED'}` } },
  }, undefined);

/** Plays [seconds, ship, trip, busy] steps, one reading a second in between. */
const play = (steps: Array<[number, Over, TripStage?, boolean?]>) => {
  let st: SituationState | null = null;
  const seen: Array<{ t: number; st: SituationState }> = [];
  steps.forEach(([from, o, trip, busy], i) => {
    for (let t = from; t < (steps[i + 1]?.[0] ?? from + 1); t++) seen.push({ t, st: (st = stepSituation(st, { at: t * 1000, ship: ship(o), trip: trip ?? 'none', busy })) });
  });
  return { at: (t: number) => seen.find((x) => x.t === t)!.st, seen };
};
const titles = (s: SituationState) => s.problems.map((p) => p.title);
const HIT = { hit: 'ANNUNCIATOR_STATE_MAJOR_FLASHING' };

test('a fight shows at once, holds 20 s after the last hit, then settles', () => {
  const { at } = play([[0, {}], [10, { lamps: HIT }], [11, {}], [60, {}]]);
  assert.equal(at(9).now, 'cruise');
  assert.equal(at(10).now, 'fight');
  assert.equal(at(29).now, 'fight');
  assert.equal(at(40).now, 'cruise');
});

test('gear down for a moment does not move the page; staying down does', () => {
  const { at } = play([[0, {}], [10, { gear: 'DEPLOYED' }], [12, {}], [20, { gear: 'DEPLOYED' }], [30, {}]]);
  assert.equal(at(11).now, 'cruise');
  assert.equal(at(15).now, 'cruise');
  assert.equal(at(22).now, 'cruise');
  assert.equal(at(23).now, 'landing');
});

test('a jump comes before a fight, a fight before damage, and the damage is still in the list', () => {
  const { at } = play([[0, {}], [5, { hull: 0.2, lamps: HIT }], [8, { hull: 0.2, lamps: HIT }, 'travelling'], [9, { hull: 0.2 }], [50, {}]]);
  assert.equal(at(5).now, 'fight');
  assert.deepEqual(titles(at(5)), ['Hull nearly gone']);
  assert.equal(at(8).now, 'jump');
  assert.equal(at(45).now, 'damage');
});

test('pointing at the page holds the calm changes, never a fight', () => {
  const { at } = play([[0, {}], [5, { gear: 'DEPLOYED' }, 'none', true], [12, { gear: 'DEPLOYED' }], [14, {}]]);
  assert.equal(at(11).now, 'cruise');
  assert.equal(at(12).now, 'landing');
  const hit = play([[0, {}], [5, { lamps: HIT }, 'none', true], [6, {}]]);
  assert.equal(hit.at(5).now, 'fight');
});

test('a dropping hull is a fight in the air; near the ground or with the gear out only with the hit light', () => {
  assert.equal(play([[0, {}], [5, { hull: 0.9 }], [6, {}]]).at(5).now, 'fight');
  assert.notEqual(play([[0, { alt: 40 }], [5, { alt: 40, hull: 0.9 }], [6, {}]]).at(5).now, 'fight');
  assert.notEqual(play([[0, { gear: 'DEPLOYED' }], [5, { gear: 'DEPLOYED', hull: 0.9 }], [6, {}]]).at(5).now, 'fight');
  assert.equal(play([[0, { alt: 40 }], [5, { alt: 40, hull: 0.9, lamps: HIT }], [6, {}]]).at(5).now, 'fight');
});

test('each side says why it is at zero', () => {
  const { at } = play([[0, {}], [5, { level: 0.5, faces: [1, 1, 0, 0] }], [8, { level: 0, faces: [0, 0, 0, 0] }], [10, { level: 0, faces: [0, 0, 0, 0], power: { shield_generators: false } }], [11, {}]]);
  assert.deepEqual(at(5).faces, ['up', 'up', 'down', 'down']);
  assert.deepEqual(titles(at(5)), ['Rear and left shields down']);
  assert.deepEqual(at(8).faces, ['down', 'down', 'down', 'down']);
  assert.deepEqual(at(10).faces, ['off', 'off', 'off', 'off']);
  assert.deepEqual(play([[0, { level: 0.5, faces: [1, 1, 0, 1] }], [2, {}]]).at(0).faces, ['up', 'up', 'down', 'up'], 'shields up: a side at zero is down, seen up or not');
});

test('a side at zero with the shields up is down; switched off is not', () => {
  const o = { level: 0.4, faces: [0.8, 0, 0, 0.2] };
  const st = play([[0, { level: 0.5, faces: [1, 1, 0, 1] }], [2, o], [3, {}]]).at(2);
  assert.deepEqual(shieldLevels(ship(o), st).sides.map((f) => `${f.name} ${f.text} ${f.down}`), ['Front 80% false', 'Right Down true', 'Rear Down true', 'Left 20% false']);
  const off = { level: 0, faces: [0, 0], power: { shield_generators: false } };
  assert.deepEqual(shieldLevels(ship(off), play([[0, off], [1, {}]]).at(0)).sides.map((f) => f.text), ['Off', 'Off']);
  assert.deepEqual(shieldLevels(null, null), { total: null, sides: [] });
});

test('what the game does not send is unknown; a light it leaves out of a live ship is off', () => {
  const s = ship();
  assert.equal(s.lamps.find((l) => l.key === 'hit')!.level, 'nominal');
  assert.equal(s.lamps.find((l) => l.key === 'pwr')!.level, 'unknown');
  assert.equal(ship({ lamps: { pwr: 'ANNUNCIATOR_STATE_OFF' } }).lamps.find((l) => l.key === 'pwr')!.level, 'off');
  assert.equal(s.lights, false);
  assert.equal(buildShip({ class_name: 'RSI_Galaxy', lights_enabled: true }, undefined).lights, true);
  assert.equal(buildShip({ class_name: 'RSI_Galaxy' }, undefined).lights, null);
});

test('shields: a quantum jump takes them down, that reads off and not shot down', () => {
  const gone = { mode: 'NAVIGATION', level: 0, faces: [0, 0, 0, 0] };
  const jump = play([[0, {}], [5, gone, 'travelling'], [20, gone, 'arrived'], [26, { level: 0.3 }]]);
  assert.deepEqual([4, 5, 19, 22, 26].map((t) => jump.at(t).shields), ['up', 'off', 'off', 'off', 'up']);
  assert.ok(jump.seen.every((x) => !x.st.problems.length));
  const levels = shieldLevels(ship(gone), jump.at(10));
  assert.deepEqual([levels.total!.text, ...levels.sides.map((x) => x.text)], ['Off', 'Off', 'Off', 'Off', 'Off']);
  assert.ok(!levels.total!.down && levels.sides.every((x) => !x.down));
});

test('shields: switched off is not shot down', () => {
  const off = { shield_generators: false };
  const nav = play([[0, {}], [5, { mode: 'NAVIGATION', power: off, level: 0.5 }], [8, { mode: 'NAVIGATION', power: off, level: 0, faces: [0, 0, 0, 0] }], [12, { level: 0, faces: [0, 0, 0, 0] }], [14, { level: 0.2 }], [15, {}]]);
  assert.deepEqual([4, 5, 9, 12, 14].map((t) => nav.at(t).shields), ['up', 'off', 'off', 'empty', 'up']);
  assert.ok(nav.seen.every((x) => !x.st.problems.length), 'a mode change is no problem');
  const shot = play([[0, {}], [5, { level: 0, faces: [0, 0, 0, 0] }], [9, { level: 0.1, faces: [0.1, 0.1, 0.1, 0.1] }], [10, {}]]);
  assert.equal(shot.at(5).shields, 'down');
  assert.deepEqual(titles(shot.at(8)), ['Shields down']);
  assert.equal(shot.at(9).shields, 'up');
  assert.equal(play([[0, { level: 0, faces: [0, 0, 0, 0] }], [5, {}]]).at(4).shields, 'empty', 'never seen up: not called down');
});

test('one side: down only when it was up before', () => {
  assert.deepEqual(titles(play([[0, {}], [5, { level: 0.7, faces: [1, 1, 0, 1] }], [6, {}]]).at(5)), ['Rear shield down']);
  assert.deepEqual(titles(play([[0, { level: 0.7, faces: [1, 1, 0, 1] }], [6, {}]]).at(5)), []);
});

test('a system off for a moment says nothing; off for longer does; not sent is not off', () => {
  const { at } = play([[0, {}], [5, { power: { coolers: false } }], [7, {}], [10, { power: { coolers: false } }], [20, {}]]);
  assert.deepEqual(titles(at(6)), []);
  assert.deepEqual(titles(at(13)), ['Coolers off']);
  const bare = buildShip({ class_name: 'RSI_Galaxy', name: 'RSI_Galaxy_1', flight: { instruments: { speed: 5 } }, health: 1 }, undefined);
  let st: SituationState | null = null;
  for (let t = 0; t < 10; t++) st = stepSituation(st, { at: t * 1000, ship: bare, trip: null });
  assert.deepEqual([st!.now, st!.shields, st!.problems.length], ['cruise', 'unknown', 0]);
});

test('a missile warning comes first', () => {
  const { at } = play([[0, {}], [5, { hull: 0.2, lamps: { misl: 'ANNUNCIATOR_STATE_MAJOR_FLASHING' } }], [6, {}]]);
  assert.deepEqual(titles(at(5)), ['Missile incoming', 'Hull nearly gone']);
  assert.equal(at(5).now, 'fight');
});

test('another ship, or a long gap, starts afresh', () => {
  assert.equal(play([[0, { hull: 0.9 }], [5, { hull: 0.5, name: 'RSI_Constellation_Andromeda_2' }], [6, {}]]).at(5).now, 'cruise', 'a lower hull is not a hit when the ship is another');
  const a = stepSituation(null, { at: 0, ship: ship({ lamps: HIT }), trip: 'none' });
  assert.equal(stepSituation(a, { at: 15_000, ship: ship(), trip: 'none' }).now, 'cruise');
});

test('recorded session: jumps lead, and the shields are never called down in one', () => {
  const l = new LocalTelemetry();
  let st: SituationState | null = null;
  const order: Situation[] = [];
  for (const f of expandSession(session as unknown as SessionFixture)) {
    const v = f.frame.vehicle?.state;
    l.apply(decodeLocal(encodeFull(f.frame, f.local)), 1_800_000_000_000 + f.t, { nav: v?.master_mode?.mode === 'VEHICLE_MASTER_MODE_NAVIGATION' });
    if (!v?.class_name) { st = null; continue; }
    st = stepSituation(st, { at: f.t, ship: buildShip(v, f.frame.weapons), trip: l.snapshot(1_800_000_000_000 + f.t).trip?.stage ?? null });
    if (order.at(-1) !== st.now) order.push(st.now);
    if (st.now === 'jump') assert.notEqual(st.shields, 'down');
  }
  assert.ok(order.filter((x) => x === 'jump').length >= 2, order.join());
});

/**
 * Your own recordings: TELEMETRY_RECORDINGS=<folder with the app's telemetry-recordings/*.log> npm run test:telemetry-page
 * They stay on the PC; only counts are printed. They hold no jump data.
 */
const dir = process.env.TELEMETRY_RECORDINGS;
test('own recordings: how often the page changes and warns', { skip: !dir && 'set TELEMETRY_RECORDINGS' }, () => {
  const sum: Record<string, number> = {};
  const add = (k: string, n: number) => (sum[k] = (sum[k] ?? 0) + n);
  const changes: Record<string, number> = {};
  const shieldFalls: Record<string, number> = {};
  let switches = 0, short = 0, total = 0, struckBy = { lamp: 0, hullOnly: 0 };
  for (const file of fs.readdirSync(dir!).filter((f) => f.endsWith('.log'))) {
    const flat = new Map<string, string>();
    let st: SituationState | null = null, last = 0, since = 0, prev: Ship | null = null;
    const tick = (at: number, s: Ship) => {
      const n = stepSituation(st, { at, ship: s, trip: null });
      const dt = st && at - st._at < 10_000 ? at - st._at : 0;
      total += dt;
      add(n.now, dt);
      if (n.problems.length) add('any warning in words', dt);
      for (const p of n.problems) add(`  ${p.title}`, dt);
      if (s.warnings.length) add('any lamp lit', dt);
      if (n._fightUntil === at + 20_000 && (st?._fightUntil ?? 0) < at) s.lamps.some((l) => l.key === 'hit' && l.level === 'bad') ? struckBy.lamp++ : struckBy.hullOnly++;
      if (st && st._ship === n._ship && prev?.shields && s.shields === 0) shieldFalls[n.shields] = (shieldFalls[n.shields] ?? 0) + 1;
      if (st && st._ship === n._ship && st.now !== n.now) {
        switches++;
        if (at - since < 3000) short++;
        changes[`${st.now} > ${n.now}`] = (changes[`${st.now} > ${n.now}`] ?? 0) + 1;
        since = at;
      } else if (!st) since = at;
      st = n;
      prev = s;
    };
    for (const line of fs.readFileSync(path.join(dir!, file), 'utf8').split('\n')) {
      let o: Obj;
      try { o = JSON.parse(line); } catch { continue; }
      if (o.kind !== 'changes') continue;
      const at = Date.parse(o.t);
      if (prev && st) for (let t = last + 1000; t < at && t - last < 30_000; t += 1000) tick(t, prev);
      for (const [k, v] of Object.entries(o.changes as Record<string, [string | null, string | null]>)) {
        if (v[1] === null) flat.delete(k);
        else flat.set(k, v[1]);
      }
      last = at;
      const snap: Obj = {};
      for (const [k, v] of flat) {
        if (!/^(vehicle|weapons)\./.test(k)) continue;
        const keys = k.split(/[.[\]]+/).filter(Boolean);
        let cur: any = snap;
        keys.forEach((key, i) => { cur = cur[key] ??= i === keys.length - 1 ? (v === '{}' ? {} : v === '[]' ? [] : v) : /^\d+$/.test(keys[i + 1]) ? [] : {}; });
      }
      const v = snap.vehicle?.state;
      if (!v?.class_name || !v.flight) { st = prev = null; continue; }
      tick(at, buildShip(v, snap.weapons));
    }
  }
  const min = (ms: number) => +(ms / 60_000).toFixed(1);
  console.log(JSON.stringify({ hoursInShips: +(total / 3_600_000).toFixed(2), switches, perHour: +(switches / (total / 3_600_000)).toFixed(1), shorterThan3s: short, struckBy, shieldFalls, changes, minutes: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, `${min(v)} (${((100 * v) / total).toFixed(1)} %)`])) }, null, 1));
  assert.ok(total > 0);
  assert.ok(switches / (total / 3_600_000) < 30, 'calm');
});
