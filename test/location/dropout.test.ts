/**
 * The flight that lost its position (Dec 27, Nyx I): take off, climb to 50 km, slow, stop, turn, long without a
 * reading. Before, the position ended after 30 minutes or about 47 km flown, with telemetry live all the way.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, learnFrom, livePosition, LOST_MS, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bodyById, pointOf } from '../../shared/location/geo';
import { needAsk } from '../../shared/location/ask';
import { SituationWatch } from '../../electron/modules/location/situation';
import { LocationService } from '../../electron/modules/location/location-service';

const T = Date.UTC(2026, 11, 27, 19, 50, 0);
const body = bodyById('nyx-i')!;
type Leg = { s: number; speed: number; climb?: number; turn?: number };

/** Flies the legs from one reading that is already `age` old; says when the position is gone, if it goes. */
function fly(legs: Leg[], age = 0) {
  let c: Carry = { ...startCarry(pointOf(body, { lat: 10, lon: 20, height: 100 }, T - age), T - age, body.system), at: T };
  let t = T, altitude = 100, heading = 90, gone: number | null = null, error = c.error;
  for (const leg of legs) {
    for (let i = 0; i < leg.s; i++) {
      t += 1000;
      altitude += leg.climb ?? 0;
      heading = (heading + (leg.turn ?? 0) + 360) % 360;
      const m: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: leg.speed, climb: leg.climb ?? 0, altitude, heading };
      c = carryOn(c, m, t);
      const p = livePosition(c, t);
      if (!p) gone ??= (t - T) / 1000;
      else {
        assert.ok(p.error >= error - 1, 'the ± never shrinks without a reading');
        error = p.error;
      }
    }
  }
  return { gone, ended: c.ended, height: c.height, error };
}

const reported: Leg[] = [
  { s: 100, speed: 250, climb: 150 }, { s: 140, speed: 300, climb: 250 },
  { s: 30, speed: 35 }, { s: 30, speed: 21 }, { s: 120, speed: 1 }, { s: 60, speed: 20, turn: 6 }, { s: 300, speed: 0.8 },
];

test('the reported flight stays all the way with its height, also from a reading already 40 minutes old', () => {
  for (const age of [0, 25 * 60_000, 40 * 60_000]) {
    const r = fly(reported, age);
    assert.equal(r.gone, null, `reading ${age / 60_000} min old`);
    assert.ok(r.height > 49_000 && r.height < 52_000, `${r.height}`);
  }
});

test('a long fast flight stays, with a ± that says how far it was flown', () => {
  const r = fly([{ s: 600, speed: 300 }]);
  assert.equal(r.gone, null);
  assert.ok(r.error > 30_000 && r.error < 100_000, `${r.error}`);
});

test('it ends when the ± is wider than the body says anything about, or telemetry was really gone', () => {
  const c = startCarry(pointOf(body, { lat: 10, lon: 20, height: 100 }, T), T, body.system);
  const still: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 0, climb: 0, altitude: 100, heading: 90 };
  assert.equal(carryOn({ ...c, error: body.radius }, { ...still, speed: 300 }, T + 1000).ended, 'loose');
  assert.equal(carryOn(c, still, T + LOST_MS).ended, null);
  assert.equal(carryOn(c, still, T + LOST_MS + 1000).ended, 'old');
});

test('a coupled ship keeps moving through a turn; only a decoupled one stands still', () => {
  const start = () => startCarry(pointOf(body, { lat: 10, lon: 20, height: 5000 }, T), T, body.system);
  const after = (coupled: boolean | undefined) => {
    let c = start();
    for (let s = 1; s <= 30; s++) c = carryOn(c, { aboard: true, coupled, landed: false, quantum: false, speed: 240, climb: -100, altitude: 5000 - 100 * s, heading: (90 + 10 * s) % 360 }, T + s * 1000);
    return c;
  };
  for (const c of [after(true), after(undefined)]) {
    assert.equal(c.course, c.heading);
    assert.ok(Math.abs(c.lat - 10) > 0.01 || Math.abs(c.lon - 20) > 0.01, 'moved');
  }
  const off = after(false);
  assert.equal(off.course, undefined);
  assert.ok(Math.abs(off.lat - 10) < 1e-6 && Math.abs(off.lon - 20) < 1e-6, 'held');
});

test('a new reading says how far off the carried position was, in metres only', () => {
  let now = T;
  const got: Array<Record<string, unknown>> = [];
  const motion: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 100, climb: 0, altitude: 1000, heading: 90 };
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => motion, system: () => 'nyx', now: () => now, onReading: (r) => got.push(r) });
  const spot = pointOf(body, { lat: 10, lon: 20, height: 1000 }, T);
  s.take(spot, now);
  now += 1000;
  s.take(pointOf(body, { lat: 10, lon: 20, height: 1200 }, now), now);
  assert.equal(got.length, 1);
  assert.deepEqual(Object.keys(got[0]).sort(), ['course', 'off', 'said', 'seconds', 'speed']);
  assert.ok(Math.abs((got[0].off as number) - 200) < 5, `${got[0].off}`);
});

/** Two readings `apart` s apart while `flown` metres lie between them, then on for a while with telemetry. */
function twoReadings(flown: number, apart: number, later: Partial<Motion> = {}) {
  const m: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 200, climb: 0, altitude: null, heading: null };
  const at = (x: number, t: number) => startCarry({ x: 4e9 + x, y: 1e9, z: 0 }, t, 'nyx');
  let c = at(0, T);
  assert.equal(c.bodyId, null);
  for (let s = 1; s < apart; s++) c = carryOn(c, m, T + s * 1000);
  c = learnFrom(c, at(flown, T + apart * 1000));
  for (let s = 1; s <= 60; s++) c = carryOn(c, { ...m, ...later }, T + (apart + s) * 1000);
  return c;
}

test('open space: two readings give the way, kept through a change of speed; a bent path gives none', () => {
  const on = twoReadings(2000, 10);
  assert.ok(Math.abs(on.point.x - 4e9 - 14_000) < 5, `${on.point.x - 4e9}`);
  // wider than a sure line, never wider than flying blind
  assert.ok(on.error > 12_000 && on.error <= 24_040, `${on.error}`);
  // a bent path is shorter than the speed says: no way from it
  assert.equal(twoReadings(1500, 10).straight, null);
  // the speed gives the length: braking after the second reading does not lose the way
  const slower = twoReadings(2000, 10, { speed: 90 });
  assert.ok(Math.abs(slower.point.x - 4e9 - 2000 - 60 * 90) < 150, `${slower.point.x - 4e9}`);
});

test('a decoupled ship at a body goes the way its two readings showed, whatever the nose does', () => {
  const m: Motion = { aboard: true, coupled: false, landed: false, quantum: false, speed: 100, climb: 0, altitude: 5000, heading: 0 };
  const at = (lon: number, t: number) => startCarry(pointOf(body, { lat: 0, lon, height: 5000 }, t), t, body.system);
  const step = (1000 / (body.radius + 5000)) * (180 / Math.PI);
  let c = at(20, T);
  for (let s = 1; s < 10; s++) c = carryOn(c, m, T + s * 1000);
  c = learnFrom(c, at(20 + step, T + 10_000));
  c = carryOn(c, { ...m, heading: 180 }, T + 11_000);
  assert.ok(Math.abs(c.course! - 90) < 0.5, `${c.course}`);
  assert.ok(c.lon > 20 + step);
});

test('a ship that decouples keeps the way it had, whatever the nose and the speed do, with the wide ±', () => {
  const fly = (c: Carry, t: number, over: Partial<Motion>) => carryOn(c, { aboard: true, coupled: true, landed: false, quantum: false, speed: 200, climb: 0, altitude: 5000, heading: 90, ...over }, T + t * 1000);
  let c = startCarry(pointOf(body, { lat: 0, lon: 20, height: 5000 }, T), T, body.system);
  for (let s = 1; s <= 10; s++) c = fly(c, s, {});
  const before = { lon: c.lon, error: c.error };
  // the speed stays and only the nose turns round: a minute later it is 12 km on, not where it decoupled
  for (let s = 11; s <= 70; s++) c = fly(c, s, { coupled: false, heading: (90 + s * 6) % 360 });
  assert.deepEqual([c.course, c.drift], [90, 2]);
  const metres = (lon: number) => ((c.lon - lon) * Math.PI * body.radius) / 180;
  assert.ok(Math.abs(metres(before.lon) - 12_000) < 200, `${metres(before.lon)}`);
  assert.ok(c.error > before.error + 23_000);
  // slower: on along the same way
  const at = c.lon;
  for (let s = 71; s <= 80; s++) c = fly(c, s, { coupled: false, speed: 100, heading: 0 });
  assert.equal(c.course, 90);
  assert.ok(c.lon > at && metres(at) > 900 && metres(at) < 1200, `${metres(at)}`);
  // coupled again, the nose says where it goes
  c = fly(c, 81, { heading: 0 });
  assert.equal(c.course, 0);
});

test('a reading in the middle of a decoupled flight does not stop the point', () => {
  const fly = (c: Carry, t: number, over: Partial<Motion>) => carryOn(c, { aboard: true, coupled: false, landed: false, quantum: false, speed: 200, climb: 0, altitude: 5000, heading: 200, ...over }, T + t * 1000);
  let c = startCarry(pointOf(body, { lat: 0, lon: 20, height: 5000 }, T), T, body.system);
  for (let s = 1; s <= 5; s++) c = fly(c, s, { coupled: true, heading: 90 });
  for (let s = 6; s <= 20; s++) c = fly(c, s, {});
  c = learnFrom(c, startCarry(pointOf(body, c, c.at), c.at, body.system));
  const at = c.lon;
  for (let s = 21; s <= 30; s++) c = fly(c, s, { speed: 150 });
  assert.equal(Math.round(c.course!), 90);
  assert.ok(c.lon > at);
});

test('decoupled and moving near a body, a reading is asked for at the picked gap', () => {
  const watch = new SituationWatch();
  const carry = startCarry(pointOf(body, { lat: 10, lon: 20, height: 5000 }, T), T, body.system);
  const ask = (over: Partial<Motion>, after: number) => {
    const m: Motion = { aboard: true, landed: false, quantum: false, speed: 100, climb: 0, altitude: 5000, heading: 90, ...over };
    return needAsk({ ...watch.next(m, carry, { gapS: 20, liveSince: T - 60_000, inTown: false }, T + after), now: T + after, lastAskAt: T });
  };
  assert.equal(ask({ coupled: false }, 19_000), null, 'the gap holds');
  assert.equal(ask({ coupled: false }, 20_000), 'loose');
  for (const over of [{ coupled: true }, {}, { coupled: false, speed: 15 }]) assert.equal(ask(over, 20_000), null, JSON.stringify(over));
});

test('read once a second, a decoupled ship still learns its way, keeps it, and flies on through a pause', () => {
  const m: Motion = { aboard: true, coupled: false, landed: false, quantum: false, speed: 145, climb: 0, altitude: 5000, heading: 200 };
  const step = (145 / (body.radius + 5000)) * (180 / Math.PI);
  const read = (t: number) => startCarry(pointOf(body, { lat: 0, lon: 20 + step * t, height: 5000 }, T + t * 1000), T + t * 1000, body.system);
  let c = carryOn(read(0), m, T + 250);
  const courses: Array<number | undefined> = [];
  for (let t = 1; t <= 12; t++) {
    for (let q = -0.75; q < 0; q += 0.25) c = carryOn(c, m, T + (t + q) * 1000);
    c = carryOn(learnFrom(c, read(t)), m, T + t * 1000 + 100);
    courses.push(c.course === undefined ? undefined : Math.round(c.course));
  }
  assert.deepEqual(courses.slice(3), Array(9).fill(90), 'known from the third second on, and kept');
  // no reading for 7 s: the point goes on, not held
  for (let t = 12.25; t <= 19; t += 0.25) c = carryOn(c, m, T + t * 1000);
  const flown = ((c.lon - 20) * Math.PI * body.radius) / 180;
  assert.ok(Math.abs(flown - 145 * 19) < 150, `${Math.round(flown)} m`);
});

test('climbing past the heights telemetry says, the ship goes on as it was going, not standing', () => {
  const read = startCarry(pointOf(body, { lat: 0, lon: 20, height: 30_000 }, T), T, body.system);
  const said: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 500, climb: 300, altitude: 30_000, heading: 90 };
  let c = carryOn(read, said, T + 250);
  for (let t = 1; t <= 10; t++) c = carryOn(c, { ...said, altitude: 30_000 + 300 * t }, T + t * 1000);
  const at = { lon: c.lon, height: c.height, error: c.error };
  const unsaid: Motion = { ...said, speed: 1000, climb: 0, altitude: null, heading: null };
  for (let t = 11; t <= 30; t++) c = carryOn(c, unsaid, T + t * 1000);
  assert.ok(c.lon > at.lon && c.height > at.height + 10_000, `${c.lon - at.lon} ${c.height - at.height}`);
  assert.ok(c.error > at.error + 10_000, 'and says how little is known');
  // standing up there is not carried on
  const still = carryOn(c, { ...unsaid, speed: 0 }, T + 31_000);
  assert.deepEqual([still.lon, still.height], [c.lon, c.height]);
});

test('a short silence of the telemetry is flown through, a longer one says how far the ship may be', () => {
  let now = T, m: Motion | null = { aboard: true, coupled: true, landed: false, quantum: false, speed: 300, climb: 0, altitude: 5000, heading: 90 };
  const service = new LocationService({ readClipboard: () => '', clipboardSeq: () => null, enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => m, places: () => [], system: () => body.system, now: () => now });
  service.tick();
  service.take(pointOf(body, { lat: 0, lon: 20, height: 5000 }, T), T);
  const run = (s: number) => { for (let i = 0; i < s * 4; i++) { now += 250; service.tick(); } return service.position()!; };
  const before = run(5);
  m = null;
  const bridged = run(8);
  assert.ok(bridged.lon > before.lon, 'on its way');
  assert.equal(service.said(now)?.speed, 300, 'and what is sent still says so');
  const later = run(4), much = run(6);
  assert.equal(much.lon, later.lon, 'then held');
  assert.ok(much.error >= later.error + 1700, `${later.error} ${much.error}`);
});

test('15 s without telemetry: never a step back, the ± covers what can have been flown, and after longer it says it has nothing', () => {
  let now = T, m: Motion | null = { aboard: true, coupled: true, landed: false, quantum: false, speed: 300, climb: 0, altitude: 5000, heading: 90 };
  const service = new LocationService({ readClipboard: () => '', clipboardSeq: () => null, enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => m, places: () => [], system: () => body.system, now: () => now });
  service.tick();
  service.take(pointOf(body, { lat: 0, lon: 20, height: 5000 }, T), T);
  const step = () => { now += 250; service.tick(); return service.position(); };
  for (let i = 0; i < 20; i++) step();
  const start = service.position()!, from = now;
  m = null;
  let last = start;
  for (let i = 0; i < 60; i++) {
    const p = step()!;
    assert.ok(p.lon >= last.lon, 'no step back');
    // the truth, flown on as before, is within the ±
    const truly = 300 * ((now - from) / 1000), shown = ((p.lon - start.lon) * Math.PI * body.radius) / 180;
    assert.ok(Math.abs(truly - shown) <= p.error + 1, `${(now - from) / 1000} s: ${Math.round(truly - shown)} m off, ±${p.error}`);
    last = p;
  }
  for (let i = 0; i < 100; i++) step();
  assert.equal(service.position(), null);
});

test('no silence is flown through after death, a jump, leaving the ship or the end of the game', () => {
  for (const end of ['downed', 'dead', 'jump', 'seat or ship', 'game closed'] as const) {
    let now = T, running = true, m: Motion | null = { aboard: true, coupled: true, landed: false, quantum: false, speed: 300, climb: 0, altitude: 5000, heading: 90 };
    const service = new LocationService({ readClipboard: () => '', clipboardSeq: () => null, enabled: () => true, gameRunning: () => running, streaming: () => true, motion: () => m, places: () => [], system: () => body.system, now: () => now });
    service.tick();
    service.take(pointOf(body, { lat: 0, lon: 20, height: 5000 }, T), T);
    const step = () => { now += 250; service.tick(); };
    for (let i = 0; i < 20; i++) step();
    const last = service.position()!;
    m = null;
    // (the game takes a moment to be known as closed; the manager hears the events)
    if (end === 'game closed') running = false;
    else if (end === 'dead') service.elsewhere();
    else if (end === 'jump') service.jumping(now);
    else service.quiet();
    for (let i = 0; i < 8; i++) step();
    assert.equal(service.said(now), null, end);
    const p = service.position();
    if (p) assert.deepEqual([p.lat, p.lon], [last.lat, last.lon], end);
  }
});

test('passing the reported heights while all but standing keeps no climb, and stays a number', () => {
  let c: Carry = { ...startCarry(pointOf(body, { lat: 10, lon: 20, height: 30_000 }, T), T, body.system), speed: 0, course: 90, climbed: 50 };
  c = carryOn(c, { aboard: true, coupled: true, landed: false, quantum: false, speed: 200, climb: 0, altitude: null, heading: null }, T + 1000);
  assert.ok(!c.straight?.lost);
  assert.ok(Number.isFinite(c.height) && Number.isFinite(c.error));
});
