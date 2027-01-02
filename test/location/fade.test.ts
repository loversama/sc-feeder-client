/** Readings a second apart: the ship starts on the way they showed and goes over to its nose. Made-up places and flights. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceFading, fadedCourse, FADE_S } from '../../shared/location/advance';
import { carryOn, learnFrom, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bearing, bodyById, pointOf, step, wrap180 } from '../../shared/location/geo';

const T = Date.UTC(2026, 11, 27, 19, 0, 0);
const body = bodyById('daymar')!;
const start = { lat: 0, lon: 0, height: 20_000 };
const motion = (more: Partial<Motion> = {}): Motion => ({ aboard: true, coupled: false, landed: false, quantum: false, speed: 200, climb: 0, altitude: null, heading: 90, ...more });
const read = (spot: typeof start, at: number) => startCarry(pointOf(body, spot, at), at, body.system);

/** `seconds` of flight towards `way` with the nose at 90, a reading every `every` seconds. */
function flown(way: number, seconds: number, every = 1, more: Partial<Motion> = {}): Carry {
  let c = read(start, T), spot = start;
  for (let ms = 250; ms <= seconds * 1000; ms += 250) {
    spot = { ...step(spot, way, 50, body.radius), height: start.height };
    c = carryOn(c, motion(more), T + ms);
    if (ms % (every * 1000) === 0) c = learnFrom(c, read(spot, T + ms));
  }
  return c;
}

test('the worked course: the way flown at the reading, the nose long after', () => {
  assert.equal(Math.round(fadedCourse(180, 90, 0)), 180);
  assert.equal(Math.round(fadedCourse(180, 90, FADE_S * 20)), 90);
  assert.ok(Math.abs(fadedCourse(350, 30, FADE_S * Math.LN2) - 10) < 1e-9);
  const p = { radius: 300_000, lat: 0, lon: 0, alt: 0, error: 30, speed: 100, course: 0, drift: 2 };
  const out = advanceFading(p, 10, 90);
  assert.ok(out.lat! > 0 && out.lon! > 0);
  assert.equal(out.course, fadedCourse(0, 90, 10));
  assert.equal(Math.round(out.error), 2030);
});

test('readings a second apart, sliding sideways: at the reading the course is the way flown, later the nose', () => {
  let c = flown(130, 10);
  assert.ok(Math.abs(wrap180(c.course! - 130)) < 1, `${c.course}`);
  const from = c;
  for (let ms = 250; ms <= 40_000; ms += 250) {
    c = carryOn(c, motion(), from.at + ms);
    if (ms === 1000) assert.ok(Math.abs(c.course! - 130) < 1, 'a second without a reading changes nothing');
    if (ms === 5000) assert.ok(c.course! > 95 && c.course! < 125, `${c.course}`);
  }
  assert.ok(Math.abs(wrap180(c.course! - 90)) < 1, `${c.course}`);
  assert.ok(bearing(from, c) > 90 && bearing(from, c) < 115, `${bearing(from, c)}`);
});

test('no heading, readings far apart, on foot or landed: nothing fades', () => {
  const dark = flown(130, 10);
  let c = dark;
  for (let s = 1; s <= 30; s++) c = carryOn(c, motion({ heading: null }), dark.at + s * 1000);
  assert.ok(Math.abs(wrap180(c.course! - 130)) < 2, `${c.course}`);
  assert.equal(flown(130, 60, 20).moved, null);
  assert.equal(carryOn(dark, motion({ aboard: false }), dark.at + 250).moved, null);
  assert.equal(carryOn(dark, motion({ landed: true }), dark.at + 250).moved, null);
});

test('decoupled and drifting well past the nose: the way is kept; coupled, the ship goes to its nose', () => {
  for (const [coupled, want] of [[false, 200], [true, 90]] as const) {
    let c = flown(200, 12, 1, { coupled });
    const at = c.at;
    for (let ms = 250; ms <= 30_000; ms += 250) c = carryOn(c, motion({ coupled }), at + ms);
    assert.ok(Math.abs(wrap180(c.course! - want)) < 2, `${coupled}: ${c.course}`);
  }
});
