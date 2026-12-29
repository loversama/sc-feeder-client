/** Distances are a straight line, as the game's markers count them; the arrival limits stay where they were. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bodyById, groundDistance, placesNear, straightDistance } from '../../shared/location/geo';
import { wayTo, type LivePosition } from '../../shared/location/carry';

const near = (a: number, b: number, within: number) => assert.ok(Math.abs(a - b) <= within, `${a} is not ${b} within ${within}`);
const R = 1_000_000, DEG_PER_KM = 180 / Math.PI / 1000;

test('618 km over a planet of 1,000 km is 608.2 km straight', () => {
  const a = { lat: 0, lon: 0, height: 0 }, b = { lat: 0, lon: 618 * DEG_PER_KM, height: 0 };
  near(groundDistance(a, b, R), 618_000, 1);
  near(straightDistance(a, b, R), 608_200, 100);
});

test('the own height is in it', () => {
  near(straightDistance({ lat: 0, lon: 0, height: 4000 }, { lat: 0, lon: 3 * DEG_PER_KM, height: 0 }, R), Math.hypot(3000, 4000), 20);
});

test('close by nothing changes: the arrival limits move by under 3 m', () => {
  for (const d of [200, 300, 500, 1000]) {
    for (const height of [0, 800, 2000]) {
      const a = { lat: 10, lon: 20, height }, b = { lat: 10 + (d / 1000) * DEG_PER_KM, lon: 20, height };
      near(straightDistance(a, b, R), d, 3);
      near(groundDistance(a, b, R + height), d, 3);
    }
  }
});

test('where the radius is far off the ground, the real distance from the middle counts', () => {
  // 26 km from the middle of a body listed with 65 km, 4 degrees apart
  const a = { lat: 0, lon: 0, height: -39_000 }, b = { lat: 0, lon: 4 };
  const real = 2 * 26_000 * Math.sin((2 * Math.PI) / 180);
  near(straightDistance(a, b, 65_000), real, 1);
  near(straightDistance(a, { ...b, height: 0 }, 65_000), real, 1);
  near(straightDistance(a, { ...b, height: -39_000 }, 65_000), real, 1);
  assert.ok(groundDistance(a, b, 65_000) > 2.4 * real);
});

test('the compass and the nearest places use it', () => {
  const me = { bodyId: 'microtech', lat: 0, lon: 0, height: 0 } as LivePosition;
  near(wayTo(me, { bodyId: 'microtech', lat: 0, lon: 618 * DEG_PER_KM, height: 0 })!.distance, 608_200, 100);
  const body = bodyById('microtech')!;
  const [first] = placesNear(body, me).slice(-1);
  assert.ok(first.distance <= 2 * (body.radius + 100_000));
});
