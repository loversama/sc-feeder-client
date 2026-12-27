import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL_BODIES, bearing, bodyAt, bodyById, groundDistance, nearestPlace, parseShowLocation, pointOf, spotOn, step, turnAngle, wrap180 } from '../../shared/location/geo';
import { SURFACE_PLACES } from '../../shared/location/data';
import { carryOn, livePosition, startCarry, wayTo, type Motion } from '../../shared/location/carry';

const T = Date.UTC(2026, 11, 20, 12, 0, 0);
const close = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} vs ${b}`);
const still: Motion = { aboard: true, heading: 0, speed: 0, climb: 0, altitude: null, landed: false, quantum: false, coupled: true };

test('only the whole coordinates line is read', () => {
  assert.deepEqual(parseShowLocation('Coordinates: x:12850457093 y:0 z:0'), { x: 12850457093, y: 0, z: 0 });
  assert.deepEqual(parseShowLocation('Coordinates: x:-18930439540.5 y:-2610058765 z:12.25\r\n'), { x: -18930439540.5, y: -2610058765, z: 12.25 });
  for (const t of ['', 'hello', 'x:1 y:2 z:3', 'Coordinates: x:1 y:2', 'see Coordinates: x:1 y:2 z:3', 'Coordinates: x:1 y:2 z:3 and more', 'Coordinates: x:1 y:2 z:3\nsecret', `Coordinates: x:${'9'.repeat(300)} y:2 z:3`])
    assert.equal(parseShowLocation(t), null, t.slice(0, 40));
});

test('turning agrees with the separately measured VerseTime numbers', () => {
  // dydrmr/VerseTime data/bodies.csv (July 2026): Hurston turns in 2.48 h with correction 27.481.
  const days = (T - Date.UTC(2020, 0, 1)) / 86_400_000;
  const theirs = (((360 - (((days / (2.48 / 24)) % 1) * 360) - 27.481) % 360) + 360) % 360;
  // StarMap has the day as 2.48000002 h; over seven years that is 0.07 degrees from 2.48.
  close(wrap180(turnAngle(bodyById('hurston')!, T) - theirs), 0, 0.1, 'Hurston');
});

test('a point over a known place reads back as that place, at any time of day', () => {
  for (const id of ['lorville', 'area18', 'shubin-mining-facility-scd-1', 'new-babbage', 'hdms-anderson', 'hdms-bezdek', 'arccorp-mining-area-157']) {
    const row = SURFACE_PLACES.find((p) => p[0] === id);
    assert.ok(row, `${id} is in the list`);
    const [, , on, lat, lon] = row;
    const body = bodyById(on)!;
    for (const at of [T, T + 3_700_000]) {
      const p = pointOf(body, { lat, lon, height: 500 }, at);
      assert.equal(bodyAt(p, body.system)?.id, on, id);
      const s = spotOn(body, p, at);
      close(groundDistance(s, { lat, lon }, body.radius), 0, 1, id);
      close(s.height, 500, 0.01, id);
      assert.ok(nearestPlace(body, s)!.distance < 1500, `${id}: nearest is close`);
    }
  }
});

test('one second of turning moves a fixed point by the ground speed of the body', () => {
  const b = bodyById('hurston')!, p = pointOf(b, { lat: 0, lon: 0, height: 0 }, T);
  close(groundDistance(spotOn(b, p, T), spotOn(b, p, T + 1000), b.radius), (2 * Math.PI * b.radius) / (b.hours * 3600), 1, 'm per second');
});

test('open space is no body; every system finds its own', () => {
  assert.equal(bodyAt({ x: 1, y: 2, z: 3 }, 'stanton'), null);
  for (const b of ALL_BODIES) assert.equal(bodyAt({ ...b.centre, z: b.centre.z + b.radius + 10 }, b.system)?.id, b.id, b.id);
});

test('north, east, and the way back', () => {
  const a = { lat: 0, lon: 0 };
  close(bearing(a, step(a, 0, 1000, 1e6)), 0, 1e-6, 'north');
  close(bearing(a, step(a, 90, 1000, 1e6)), 90, 1e-6, 'east');
  assert.ok(step(a, 90, 1000, 1e6).lon > 0 && step(a, 0, 1000, 1e6).lat > 0);
  close(groundDistance(a, step(a, 222, 5000, 1e6), 1e6), 5000, 0.001, 'distance');
});

const daymar = bodyById('daymar')!;
const fix = () => startCarry(pointOf(daymar, { lat: 10, lon: 20, height: 100 }, T), T, 'stanton');

test('a reading is a point; flying moves it and widens it', () => {
  let c = fix();
  assert.equal(livePosition(c, T)!.estimate, false);
  for (let i = 1; i <= 100; i++) c = carryOn(c, { ...still, heading: 90, speed: 100, altitude: 5000 }, T + i * 100);
  const p = livePosition(c, T + 10_000)!;
  close(groundDistance(p, { lat: 10, lon: 20 }, daymar.radius), 1000, 3, 'ten seconds at 100 m/s');
  assert.equal(p.estimate, true);
  close(p.error, 30 + 2 * 1000, 40, 'error: below the fast speed it may be going backwards');
});

test('climbing is not ground covered, and the game altitude sets the height', () => {
  let c = carryOn(fix(), { ...still, speed: 50, climb: 50, altitude: 1000 }, T + 1000);
  c = carryOn(c, { ...still, speed: 50, climb: 50, altitude: 1400 }, T + 2000);
  close(c.height, 100 + 50 + 400, 0.5, 'height follows the altitude');
  close(groundDistance(c, { lat: 10, lon: 20 }, daymar.radius), 0, 1, 'straight up');
});

test('landed stays put; on foot nothing moves and it gets loose, then ends', () => {
  let c = carryOn(fix(), { ...still, speed: 3, landed: true }, T + 1000);
  close(c.lat, 10, 1e-6, 'landed');
  c = carryOn(c, { ...still, aboard: false, heading: null, speed: null }, T + 101_000);
  close(c.lat, 10, 1e-6, 'on foot');
  close(c.error, 30 + 500, 1, 'on foot error');
  // kilometres walked do not end it; a ± wider than the body does
  c = carryOn(c, { ...still, aboard: false }, T + 601_000);
  close(c.error, 30 + 3000, 1, 'still there');
  c = carryOn({ ...c, error: 300_000 }, { ...still, aboard: false }, T + 602_000);
  assert.equal(c.ended, 'loose');
  assert.equal(livePosition(c, T + 602_000), null);
});

test('quantum, a ± wider than the body and a long telemetry gap end it; leaving the body does not', () => {
  const calm = () => carryOn(fix(), still, T + 100);
  assert.equal(carryOn(calm(), { ...still, quantum: true }, T + 200).ended, 'quantum');
  assert.equal(carryOn(calm(), { ...still, speed: 30_000 }, T + 200).ended, 'quantum');
  let c = carryOn(fix(), { ...still, altitude: 100 }, T + 100);
  c = carryOn(c, { ...still, altitude: 800_000 }, T + 200);
  assert.deepEqual([c.ended, c.bodyId], [null, null], 'out of the zone: a point in open space');
  assert.equal(carryOn({ ...fix(), error: 200_000 }, { ...still, speed: 2000 }, T + 60_000).ended, 'loose');
  assert.equal(carryOn(fix(), still, T + 31 * 60_000).ended, 'old');
  assert.equal(livePosition(fix(), T + 60_000), null, 'telemetry went quiet');
});

test('the way to somebody on the same body', () => {
  const a = livePosition(fix(), T)!;
  const w = wayTo(a, { bodyId: 'daymar', lat: 10, lon: 21, height: 100 })!;
  close(w.bearing, 90, 0.2, 'east');
  close(w.distance, (Math.PI / 180) * daymar.radius * Math.cos((10 * Math.PI) / 180), 2, 'one degree');
  assert.equal(wayTo(a, { bodyId: 'yela', lat: 0, lon: 0, height: 0 }), null);
});
