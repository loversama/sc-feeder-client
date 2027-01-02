/** Decoupled with readings a second apart: the way flown is held until thrust shows. Made-up places and flights. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, learnFrom, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bodyById, pointOf, step, wrap180 } from '../../shared/location/geo';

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
/** `seconds` more without a reading; `said` gives each frame. */
function on(c: Carry, seconds: number, said: (s: number) => Partial<Motion> = () => ({})): Carry {
  const at = c.at;
  for (let ms = 250; ms <= seconds * 1000; ms += 250) c = carryOn(c, motion(said(ms / 1000)), at + ms);
  return c;
}
const off = (c: Carry, want: number) => Math.abs(wrap180(c.course! - want));

test('nothing changes: the way is held, however far off the nose', () => {
  const c = on(flown(150, 10), 40);
  assert.ok(off(c, 150) < 1, `${c.course}`);
});

test('thrust turns the way to the nose: speeding up, slowing down, climbing harder', () => {
  const from = flown(150, 10);
  for (const said of [(s: number) => ({ speed: 200 + 10 * Math.min(s, 10) }), (s: number) => ({ speed: 200 - 10 * Math.min(s, 10) }), (s: number) => ({ climb: 10 * Math.min(s, 10) })]) {
    const little = on(from, 2, said), much = on(from, 20, said);
    assert.ok(little.course! < 149 && little.course! > 120, `${little.course}`);
    assert.ok(off(much, 90) < off(little, 90) && much.course! < 120, `${much.course}`);
  }
});

test('the nose turning pulls the way along, only part of the turn', () => {
  const c = on(flown(150, 10), 10, (s) => ({ heading: 90 - 9 * Math.min(s, 10) }));
  assert.ok(off(c, 150) > 10 && off(c, 0) > 10, `${c.course}`);
});

test('a new reading starts again from the way it shows', () => {
  let c = on(flown(150, 10), 4, (s) => ({ speed: 200 + 20 * s }));
  assert.ok(c.course! < 140, `${c.course}`);
  c = flown(40, 10);
  assert.ok(off(c, 40) < 1, `${c.course}`);
});

test('coupled, no heading, readings far apart, on foot or landed: no held way of this kind', () => {
  assert.equal(flown(150, 10, 1, { coupled: true }).moved, null);
  assert.equal(flown(150, 60, 20).moved, null);
  const c = flown(150, 10);
  assert.ok(c.moved);
  for (const over of [{ coupled: true }, { heading: null }, { aboard: false }, { landed: true }]) assert.equal(carryOn(c, motion(over), c.at + 250).moved, null, JSON.stringify(over));
});
