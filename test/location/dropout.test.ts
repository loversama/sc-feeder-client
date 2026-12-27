/**
 * The flight that lost its position (Dec 27, Nyx I): take off, climb to 50 km, slow, stop, turn, long without a
 * reading. Before, the position ended after 30 minutes or about 47 km flown, with telemetry live all the way.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { carryOn, livePosition, LOST_MS, startCarry, type Carry, type Motion } from '../../shared/location/carry';
import { bodyById, pointOf } from '../../shared/location/geo';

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
  assert.ok(r.error > 100_000 && r.error < 400_000, `${r.error}`);
});

test('it ends when the ± is wider than the body says anything about, or telemetry was really gone', () => {
  assert.equal(fly([{ s: 1800, speed: 300 }]).ended, 'loose');
  const c = startCarry(pointOf(body, { lat: 10, lon: 20, height: 100 }, T), T, body.system);
  const still: Motion = { aboard: true, coupled: true, landed: false, quantum: false, speed: 0, climb: 0, altitude: 100, heading: 90 };
  assert.equal(carryOn(c, still, T + LOST_MS).ended, null);
  assert.equal(carryOn(c, still, T + LOST_MS + 1000).ended, 'old');
});
