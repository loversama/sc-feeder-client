/**
 * How wide the ± is, against a real flight (Dec 27): how far the carried point was from the next reading. The ± of
 * that build was 30 m and twice the metres flown, which gives the distance each of these had flown.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bodyById, pointOf } from '../../shared/location/geo';

const T = Date.UTC(2026, 11, 27, 21, 40, 0);
const body = bodyById('nyx-i')!;
const flight: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 0, climb: 0, altitude: 5000, heading: 90 };

/** `metres` flown in `seconds` (at `speed`, then standing), turning `turn` degrees on the way. */
function flown(metres: number, seconds: number, speed: number, turn = 0, over: Partial<Motion> = {}) {
  let c: Carry = startCarry(pointOf(body, { lat: 10, lon: 20, height: 5000 }, T), T, body.system);
  const moving = Math.round(metres / speed);
  for (let s = 1; s <= seconds; s++) {
    const m = { ...flight, speed: s <= moving ? speed : 0, heading: 90 + (turn * Math.min(s, moving)) / moving, ...over };
    c = carryOn(c, m, T + s * 1000);
  }
  return c.error;
}

/** metres off, seconds, metres flown, m/s while moving */
const real: Array<[number, number, number, number]> = [[415, 111, 19_242, 180], [414, 50, 4374, 140], [22, 137, 472, 20], [8, 7, 0, 1], [169, 70, 196, 20]];

test('each reading of the real flight lies inside the ±, with room', () => {
  for (const [off, seconds, metres, speed] of real) {
    const said = flown(metres, seconds, speed);
    console.log(`# ${off} m off, ±${Math.round(said)} m`);
    assert.ok(said >= 1.9 * off, `${off}: ±${said}`);
  }
  // the two that were 93 and 21 times too cautious
  assert.ok(flown(19_242, 111, 180) < 6000);
  assert.ok(flown(4374, 50, 140) < 3 * 414);
});

test('turns made widen it, standing does not, and it stays wide where the direction is not known', () => {
  assert.ok(flown(4374, 50, 140, 180) > flown(4374, 50, 140) + 800);
  assert.equal(flown(0, 600, 1), 30);
  for (const over of [{ coupled: false }, { coupled: undefined }]) assert.ok(flown(4374, 50, 140, 0, over) >= 4300, JSON.stringify(over));
});
