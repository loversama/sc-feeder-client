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
