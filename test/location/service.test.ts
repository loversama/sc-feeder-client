import test from 'node:test';
import assert from 'node:assert/strict';
import { LocationService, POLL_MS, SETTLE_MS } from '../../electron/modules/location/location-service';
import { motionOf } from '../../electron/modules/location/motion';
import { bodyById, pointOf } from '../../shared/location/geo';
import type { Motion } from '../../shared/location/carry';
import { compassState } from '../../electron/modules/location/compass-state';

const daymar = bodyById('daymar')!;
const T = Date.UTC(2026, 11, 20, 12, 0, 0);
const line = (lat: number, at: number) => {
  const p = pointOf(daymar, { lat, lon: 0, height: 10 }, at);
  return `Coordinates: x:${p.x} y:${p.y} z:${p.z}`;
};

function rig() {
  const o = { now: T, clip: 'a password', reads: 0, game: true, live: true, on: true, motion: null as Motion | null };
  const s = new LocationService({
    readClipboard: () => (o.reads++, o.clip), enabled: () => o.on, gameRunning: () => o.game, streaming: () => o.live,
    motion: () => o.motion, system: () => 'stanton', now: () => o.now,
  });
  const run = (ms: number) => { for (let t = 0; t < ms; t += POLL_MS) { o.now += POLL_MS; s.tick(); } };
  return { o, s, run };
}

test('the clipboard is left alone until telemetry has been live for a while, and when switched off', () => {
  const { o, run } = rig();
  run(SETTLE_MS - POLL_MS);
  assert.equal(o.reads, 0);
  run(1000);
  assert.ok(o.reads > 0);
  for (const off of ['game', 'live', 'on'] as const) {
    o[off] = false;
    const before = o.reads;
    run(2000);
    assert.equal(o.reads, before, off);
    o[off] = true;
    run(SETTLE_MS + 1000);
  }
});

test('a line already lying there is not taken; a new one is', () => {
  const { o, s, run } = rig();
  o.clip = line(5, T);
  run(SETTLE_MS + 2000);
  assert.equal(s.position(), null, 'age unknown');
  o.clip = line(20, o.now);
  run(POLL_MS);
  const p = s.position()!;
  assert.equal(p.bodyId, 'daymar');
  assert.ok(Math.abs(p.lat - 20) < 0.001 && Math.abs(p.lon) < 0.02, `${p.lat} ${p.lon}`);
  run(2000);
  assert.equal(s.position()!.fixAt, p.fixAt, 'the same line is one reading');
});

test('other text changes nothing, and closing the game forgets where you were', () => {
  const { o, s, run } = rig();
  run(SETTLE_MS + 1000);
  o.clip = line(20, o.now);
  run(POLL_MS);
  o.clip = 'something private';
  run(1000);
  assert.ok(s.position());
  o.game = false;
  run(POLL_MS);
  assert.equal(s.position(), null);
});

test('motion from the telemetry sections', () => {
  const state = (v: unknown) => ({ section: (n: string) => (n === 'actor' ? {} : v ? { state: v } : undefined) });
  assert.equal(motionOf({ section: () => undefined }, T, false), null);
  assert.equal(motionOf(state(null), T, false)!.aboard, false);
  const m = motionOf(state({ flight: { state: {}, instruments: { speed: 120, heading: 90, altitude: 3.4e38, radar_altitude: 5 } } }), T, false)!;
  assert.deepEqual(m, { aboard: true, heading: 90, speed: 120, climb: 0, altitude: null, landed: false, quantum: false });
  assert.equal(motionOf(state({ flight: { instruments: { speed: 30_000 } } }), T, false)!.quantum, true);
});

test('the compass: heading, then the people and the nearest place when you are somewhere known', () => {
  assert.equal(compassState(null, null, []), null);
  assert.deepEqual(compassState(42.04, null, []), { heading: 42, markers: [] });
  const me = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 0, lon: 0, height: 0, estimate: false, error: 30, fixAt: T, near: { id: 'x', name: 'Test place', distance: 5000, bearing: 180 } };
  const s = compassState(0, me, [{ key: 'a', name: 'Test_Ava', bodyId: 'daymar', lat: 0, lon: 1, height: 0 }, { key: 'b', name: 'Test_Bo', bodyId: 'yela', lat: 0, lon: 1, height: 0 }])!;
  assert.deepEqual(s.markers.map((m) => [m.label, m.bearing, m.kind]), [['Test_Ava', 90, 'party'], ['Test place', 180, 'place']]);
});
