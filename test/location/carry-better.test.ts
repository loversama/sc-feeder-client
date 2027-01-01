/** How the position is carried between two readings: scripted flights with a known truth. Made-up places. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, learnFrom, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bodyById, groundDistance, pointOf, step } from '../../shared/location/geo';
import { LocationService, SLIDE_MS } from '../../electron/modules/location/location-service';

const T = Date.UTC(2026, 11, 27, 19, 0, 0);
const body = bodyById('daymar')!;
const start = { lat: 0, lon: 0, height: 20_000 };
const motion = (speed: number, more: Partial<Motion> = {}): Motion => ({ aboard: true, coupled: true, landed: false, quantum: false, speed, climb: 0, altitude: null, heading: 90, ...more });
const from = () => startCarry(pointOf(body, start, T), T, body.system);
const gone = (c: Carry) => groundDistance(start, c, body.radius);

test('speeding up and slowing down: the mean of two frames, four a second', () => {
  let c = from(), truth = 0;
  const speed = (s: number) => (s < 20 ? 30 * s : 600); // 30 m/s² for 20 s, then steady
  for (let ms = 250; ms <= 40_000; ms += 250) {
    c = carryOn(c, motion(speed(ms / 1000)), T + ms);
    truth += ((speed(ms / 1000) + speed((ms - 250) / 1000)) / 2) * 0.25;
  }
  // the truth is along the ground at the height flown; the first step has no frame before it
  const flown = truth * (body.radius / (body.radius + start.height));
  assert.ok(Math.abs(gone(c) - flown) < 5, `${Math.round(gone(c) - flown)} m`);
});

test('hovering is standing still, whatever small speed is reported', () => {
  let c = from();
  for (let s = 1; s <= 120; s++) c = carryOn(c, motion(0.6, { climb: 0.4, heading: (s * 7) % 360 }), T + s * 1000);
  assert.ok(gone(c) < 0.01);
  assert.ok(Math.abs(c.height - start.height) < 0.01);
});

test("a reading that moves the estimate a little slides there on the player's displays; the message has it at once", () => {
  let now = T;
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => null, system: () => body.system, now: () => now });
  s.take(pointOf(body, start, now), now);
  assert.deepEqual(s.shown(), s.position(), 'the first is shown at once');
  const near = step(start, 90, 400, body.radius);
  now += 30_000;
  s.take(pointOf(body, { ...near, height: start.height }, now), now);
  const at = (ms: number) => {
    now = T + 30_000 + ms;
    return Math.round(groundDistance(s.shown()!, near, body.radius));
  };
  assert.ok(Math.abs(at(0) - 400) < 5 && Math.abs(at(SLIDE_MS / 2) - 200) < 5);
  assert.equal(at(SLIDE_MS), 0);
  assert.ok(groundDistance(s.position()!, near, body.radius) < 1);
  // far off: nothing to slide, it is another place
  now = T + 60_000;
  const far = step(start, 90, 9000, body.radius);
  s.take(pointOf(body, { ...far, height: start.height }, now), now);
  assert.ok(groundDistance(s.shown()!, far, body.radius) < 1);
});

test('a slow turn teaches no heading offset: the line between its two ends is not where the nose pointed', () => {
  let c = from(), heading = 90;
  for (let s = 1; s <= 60; s++) c = carryOn(c, motion(200, { heading: (heading += 2) % 360 }), T + s * 1000);
  const next = startCarry(pointOf(body, c, c.at), c.at, body.system);
  assert.equal(learnFrom(c, next).track, null);
  // straight, it does
  let d = from();
  for (let s = 1; s <= 60; s++) d = carryOn(d, motion(200), T + s * 1000);
  assert.ok(learnFrom(d, startCarry(pointOf(body, d, d.at), d.at, body.system)).track);
});

test('a new reading does not say level: climb, speed and course stand until the next frame', () => {
  let c = from();
  for (let t = 1; t <= 3; t++) c = carryOn(c, { aboard: true, heading: 90, speed: 401, climb: -69, altitude: null, landed: false, quantum: false, coupled: true }, T + t * 1000);
  const next = learnFrom(c, startCarry(pointOf(body, c, c.at), c.at, body.system));
  assert.deepEqual([next.climb, next.speed, next.course, next.drift], [-69, 401, c.course, c.drift]);
  assert.notEqual(next.course, undefined);
  // another body, or nothing heard for long: nothing is taken over
  assert.equal(learnFrom(c, startCarry(pointOf(body, c, c.at), c.at + 60_000, body.system)).climb, 0);
});

/** High up the game says no heading, climb or height, only the speed: here 380 of 430 m/s upwards, on a course of 167. */
test('no heading and no climb: the way and the climb come from readings, and nothing is said of an unknown climb', () => {
  const along = Math.sqrt(430 ** 2 - 380 ** 2), dark: Motion = { aboard: true, heading: null, speed: 430, climb: null, altitude: null, landed: false, quantum: false };
  const at = (s: number) => pointOf(body, { lat: start.lat + (along * s * Math.cos((167 * Math.PI) / 180) * 180) / (Math.PI * body.radius), lon: start.lon + (along * s * Math.sin((167 * Math.PI) / 180) * 180) / (Math.PI * body.radius * Math.cos((start.lat * Math.PI) / 180)), height: start.height + 380 * s }, T + s * 1000);
  let c = startCarry(at(0), T, body.system);
  c = carryOn(c, dark, T + 500);
  assert.equal(c.noClimb, true);
  for (let s = 1; s <= 8; s++) {
    c = carryOn(c, dark, T + s * 1000);
    c = learnFrom(c, startCarry(at(s), T + s * 1000, body.system));
  }
  assert.ok(Math.abs(c.course! - 167) < 3, `course ${c.course}`);
  assert.ok(Math.abs(c.climb - 380) < 15 && !c.noClimb, `climb ${c.climb}`);
  // and between readings it goes on, upwards too
  const on = carryOn(carryOn(c, dark, c.at + 1000), dark, c.at + 2000);
  assert.ok(Math.abs(on.height - c.height - 760) < 30, `${on.height - c.height} m up`);
  assert.ok(Math.abs(on.course! - 167) < 3);
});

test("leaving a body's zone on a way the readings show goes on without a step", () => {
  const dark: Motion = { aboard: true, heading: null, speed: 1000, climb: 0, altitude: null, landed: false, quantum: false };
  const up = (s: number) => pointOf(body, { lat: 10, lon: 20, height: body.zone - body.radius - 5_000 + 1000 * s }, T + s * 1000);
  let c = startCarry(up(0), T, body.system);
  assert.equal(c.bodyId, body.id);
  let last = up(0);
  for (let s = 1; s <= 80; s++) {
    c = carryOn(c, dark, T + s * 1000);
    if (s <= 15) c = learnFrom(c, startCarry(up(s), T + s * 1000, body.system));
    if (s <= 2) continue;
    const p = c.bodyId ? pointOf(body, c, T + s * 1000) : c.point;
    if (s > 16) assert.ok(Math.abs(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z) - 1000) < 50, `at ${s}: ${Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)}`);
    last = p;
  }
  assert.equal(c.bodyId, null);
});
