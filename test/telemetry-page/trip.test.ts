import { otherTrip, stepJump, type SharedJump } from '../../shared/telemetry/other-trip';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import session from '../telemetry/fixtures/session.json';
import { encodeFull } from '../telemetry/full-frame';
import { decodeLocal } from '../../electron/modules/telemetry/local-schema';
import { LocalTelemetry } from '../../electron/modules/telemetry/local-telemetry';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import { stepTrip, type Trip, type TripReading, type TripState } from '../../shared/telemetry/trip';
import { tripText } from '../../src/telemetry/widgets/local-format';

const frames = expandSession(session as unknown as SessionFixture);
const T0 = 1_800_000_000_000;
const replay = (from: number, to: number) => {
  const l = new LocalTelemetry();
  const seen: Array<{ t: number; trip: Trip }> = [];
  for (const f of frames.filter((x) => x.t >= from * 1000 && x.t <= to * 1000)) {
    l.apply(decodeLocal(encodeFull(f.frame, f.local)), T0 + f.t, { nav: f.frame.vehicle?.state?.master_mode?.mode === 'VEHICLE_MASTER_MODE_NAVIGATION' });
    const trip = l.snapshot(T0 + f.t).trip;
    if (trip) seen.push({ t: f.t / 1000, trip });
  }
  return { l, seen, stages: seen.map((s) => s.trip.stage).filter((s, i, a) => s !== a[i - 1]) };
};
const forward = (trips: Trip[]) => trips.every((t, i) => !i || (t.progress ?? 0) >= (trips[i - 1].progress ?? 0));

test('recording, the jump of a third of a second to Port Tressler: reads calmly', () => {
  const { l, seen, stages } = replay(485, 530);
  assert.deepEqual(stages, ['none', 'charging', 'idle', 'charging', 'ready', 'aligning', 'travelling', 'arrived', 'charging'], stages.join());
  const jump = seen.filter((s) => s.trip.stage === 'travelling').map((s) => s.trip);
  assert.ok(jump.length >= 3 && forward(jump));
  assert.ok(jump.every((t) => t.target?.name === 'Port Tressler' && t.origin?.name === 'microTech' && !t.joined));
  const arrived = seen.filter((s) => s.trip.stage === 'arrived');
  assert.ok(arrived.at(-1)!.t - arrived[0].t > 4, 'shown long enough to read, though the drive went idle, cooldown, idle');
  assert.ok(arrived.every((s) => s.trip.progress === 1 && s.trip.target?.name === 'Port Tressler'));
  assert.deepEqual(l.events.filter((e) => e.type === 'local_quantum').map((e) => e.summary), ['Arrived at Port Tressler', 'Jumping to Port Tressler']);
});

test('recording, the 32 second jump without a destination: forward only, never named, reaches the end', () => {
  const { l, seen, stages } = replay(530, 600);
  assert.deepEqual(stages.slice(-5), ['aligning', 'travelling', 'arrived', 'cooldown', 'idle'], stages.join());
  const jump = seen.filter((s) => s.trip.stage === 'travelling').map((s) => s.trip);
  assert.ok(jump.length > 50 && forward(jump));
  assert.ok(jump[0].progress! < 0.01 && jump.at(-1)!.progress! > 0.99, `${jump[0].progress} .. ${jump.at(-1)!.progress}`);
  assert.ok(jump.every((t) => t.target === null && t.origin?.name === 'microTech'), 'no name, and the origin is where it began');
  assert.ok(jump.slice(10, 40).every((t) => t.speed! > 1e7 && t.speed! < 3e8), 'a believable speed');
  assert.equal(tripText(jump[5], 100, 100).to, 'Quantum travel');
  const arrived = seen.filter((s) => s.trip.stage === 'arrived').map((s) => s.trip);
  assert.equal(arrived[0].target, null);
  assert.equal(arrived.at(-1)!.target?.id, 'RR_MIC_L1', 'named once the game says where we are');
  assert.ok(arrived.every((t) => t.target?.id !== 'StantonStar'), 'the region flown through is not the destination');
  assert.equal(l.events.filter((e) => e.type === 'local_quantum').length, 2);
});

test('VOIDLOG started in mid-jump: time and distance, no made-up start', () => {
  const { seen } = replay(560, 600);
  assert.equal(seen[0].trip.stage, 'travelling');
  for (const { trip } of seen.filter((s) => s.trip.stage === 'travelling')) assert.deepEqual([trip.joined, trip.origin, trip.progress, trip.eta! > 0], [true, null, null, true]);
  assert.ok(seen.some((s) => s.trip.stage === 'arrived'), 'it still knows when it got there');
});

// --- made-up sequences ------------------------------------------------------------------------------------------
const R = (at: number, o: Partial<TripReading> = {}): TripReading => ({ at, nav: true, phase: 'idle', spool: 100, calibration: 0, target: null, eta: null, distance: null, here: { id: 'A', name: 'Alpha' }, ...o });
const B = { id: 'B', name: 'Beta' };
const run = (rs: TripReading[]) => rs.reduce<TripState[]>((a, r) => [...a, stepTrip(a.at(-1) ?? null, r)], []);

test('interrupted half way: says so, stays where it was, does not run to the end', () => {
  const s = run([R(0, { phase: 'aligning', target: B }), R(1000, { phase: 'travelling', target: B, eta: 20, distance: 1000e6 }), R(6000, { phase: 'travelling', eta: 10, distance: 500e6 }), R(7000), R(12_000), R(13_500)]);
  assert.deepEqual(s.map((x) => x.stage), ['aligning', 'travelling', 'travelling', 'interrupted', 'interrupted', 'idle']);
  assert.equal(s[3].progress, 0.5);
  assert.equal(s[2].target?.name, 'Beta', 'the last name seen for this jump');
  assert.match(tripText(s[3], 100, 0).hint, /500,000 km short of Beta/);
});

test('rounding and odd frames never move it back; a missing distance holds it', () => {
  const s = run([R(0, { phase: 'aligning' }), R(100, { phase: 'travelling', distance: 100 }), R(200, { phase: 'travelling', distance: 60 }), R(300, { phase: 'travelling', distance: 62 }), R(400, { phase: 'travelling', distance: null }), R(500, { phase: 'travelling', distance: 40 })]);
  assert.deepEqual(s.slice(1).map((x) => Math.round(x.progress! * 100)), [0, 40, 40, 40, 60]);
});

test('a stutter (the same distance over and over) is not a standstill', () => {
  const s = run([R(0, { phase: 'aligning' }), R(100, { phase: 'travelling', distance: 1000e6 }), R(400, { phase: 'travelling', distance: 970e6 }), R(800, { phase: 'travelling', distance: 970e6 }), R(1200, { phase: 'travelling', distance: 970e6 })]);
  assert.equal(Math.round(s.at(-1)!.speed! / 1e6), 100);
});

test('the next jump starts from nothing: old name, origin and progress are gone', () => {
  const s = run([R(0, { phase: 'aligning', target: B }), R(1000, { phase: 'travelling', target: B, eta: 0.5, distance: 100 }), R(1300), R(1500, { phase: 'aligning', here: B }), R(2000, { phase: 'travelling', here: B, eta: 9, distance: 5000 })]);
  assert.equal(s[2].stage, 'arrived');
  assert.deepEqual([s[3].stage, s[3].target], ['aligning', null]);
  assert.deepEqual([s[4].target, s[4].origin?.name, s[4].progress], [null, 'Beta', 0]);
});

test('a long gap in mid-jump: the start is no longer claimed', () => {
  const s = run([R(0, { phase: 'aligning' }), R(500, { phase: 'travelling', distance: 1000 }), R(60_000, { phase: 'travelling', distance: 300 })]);
  assert.deepEqual([s[2].joined, s[2].progress], [true, null]);
});

test('before the jump: the line charges, then is ready; out of NAV there is no trip', () => {
  const s = run([R(0, { spool: 50 }), R(1, { calibration: 50 }), R(2, { calibration: 100 }), R(3), R(4, { nav: false, phase: 'off', spool: 0 })]);
  assert.deepEqual(s.map((x) => [x.stage, x.charge]), [['charging', 0.25], ['charging', 0.75], ['ready', 1], ['idle', 0.5], ['none', 0]]);
  assert.equal(tripText(s[3], 100, 0).title, 'No destination set');
});

test('another goal in mid-jump is a new trip: no origin or share is claimed for it', () => {
  const C = { id: 'C', name: 'Gamma' };
  const s = run([R(0, { phase: 'aligning', target: B }), R(500, { phase: 'travelling', target: B, distance: 1e9 }), R(900, { phase: 'travelling', target: B, distance: 9e8 }), R(1300, { phase: 'travelling', target: C, distance: 8e8 }), R(1700, { phase: 'travelling', target: C, distance: 7e8 })]);
  assert.deepEqual(s.slice(2).map((x) => [x.target?.name, x.joined, x.progress !== null]), [['Beta', false, true], ['Gamma', true, false], ['Gamma', true, false]]);
});

test('the dot follows the distance left, not the clock: accelerate, cruise, decelerate', () => {
  // A 60 s jump over 1,000,000 km: 15 s speeding up, 30 s at speed, 15 s slowing down (made-up profile).
  const D = 1000e6;
  const v = D / 45; // area under the speed curve: 7.5 v + 30 v + 7.5 v
  const covered = (t: number) =>
    t <= 15 ? 0.5 * (v / 15) * t * t : t <= 45 ? 7.5 * v + v * (t - 15) : D - 0.5 * (v / 15) * (60 - t) ** 2;
  const times = Array.from({ length: 12 }, (_, i) => i * 5); // a reading every 5 s until just before the end
  const s = run([R(-1000, { phase: 'aligning', target: B }), ...times.map((t) => R(t * 1000, { phase: 'travelling', target: B, eta: 60 - t, distance: D - covered(t) })), R(61_000, { phase: 'idle' })]);
  const trip = s.slice(1, -1);
  for (const [i, t] of times.entries()) {
    assert.ok(Math.abs(trip[i].progress! - covered(t) / D) < 1e-9, `t=${t}: ${trip[i].progress} vs ${covered(t) / D}`);
    assert.equal(trip[i].eta, 60 - t, 'the ETA is only the label');
  }
  // After 10 s a sixth of the time has passed (17 %) but only 7.4 % of the way: the dot stays near the start.
  assert.ok(Math.abs(trip[2].progress! - 1 / 13.5) < 1e-9 && trip[2].progress! < 10 / 60 / 2);
  // Half the time is half the way here (the profile is symmetric), and slowing down still moves it forward.
  assert.ok(Math.abs(trip[6].progress! - 0.5) < 1e-9);
  assert.ok(trip.every((x, i) => !i || x.progress! >= trip[i - 1].progress!));
  assert.ok(trip.at(-1)!.progress! > 0.98, '98 % of the way 5 s before the end, while slowing down');
  assert.deepEqual([s.at(-1)!.stage, s.at(-1)!.progress], ['arrived', 1]);
});

test("another player's jump, from the map's list, reads like your own", () => {
  const at = Date.parse('2026-01-01T12:00:00Z');
  const jump: SharedJump = { id: 'j1', phase: 'travelling', from: { id: 'Hurston' }, to: { id: 'microTech' }, startedAt: new Date(at).toISOString(), updatedAt: new Date(at).toISOString(), etaSeconds: 200, remainingM: 4e10, totalM: 5e10 };
  let m = stepJump(null, jump, at);
  assert.deepEqual({ ...otherTrip(m, at + 2000)!, since: 0 }, { stage: 'travelling', origin: { id: 'Hurston', name: 'Hurston' }, target: { id: 'microTech', name: 'microTech' }, charge: 1, progress: 0.19999999999999996, eta: 198, distance: 4e10, speed: null, joined: false, since: 0 });
  // two readings of the distance left give the speed
  m = stepJump(m, { ...jump, updatedAt: new Date(at + 5000).toISOString(), remainingM: 3e10 }, at + 5000);
  assert.equal(otherTrip(m, at + 5000)!.speed, 2e9);
  // the same reading again keeps it; a silent one says nothing about the speed
  m = stepJump(m, m!.jump, at + 10_000);
  assert.equal(otherTrip(m, at + 10_000)!.speed, 2e9);
  assert.equal(otherTrip(m, at + 40_000)!.speed, null);
  // only worked out as far as the body; not named at all
  assert.equal(otherTrip(stepJump(null, { ...jump, near: true }, at), at)!.target!.name, 'near microTech');
  assert.equal(otherTrip(stepJump(null, { ...jump, to: undefined }, at), at)!.target, null);
  // nothing from the start: no share of the way, no origin
  const joined = otherTrip(stepJump(null, { ...jump, joined: true }, at), at)!;
  assert.deepEqual([joined.origin, joined.progress], [null, null]);
  assert.equal(otherTrip(stepJump(m, { ...jump, phase: 'obstructed' }, at), at)!.stage, 'interrupted');
  assert.equal(stepJump(m, { ...jump, phase: 'planned' }, at), null);
  assert.equal(stepJump(m, null, at), null);
});
