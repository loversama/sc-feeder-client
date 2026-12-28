import test from 'node:test';
import assert from 'node:assert/strict';
import { TURN_APART_MS, LocationService, POLL_MS, SETTLE_MS, type Fix } from '../../electron/modules/location/location-service';
import { turnStore, type LearnedTurns } from '../../electron/modules/location/learned-turns';
import { motionOf } from '../../electron/modules/location/motion';
import { droppedKeyNote, pickKey } from '../../shared/location/keys';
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

test('the key for one ask: one the game binds counts as none', () => {
  assert.equal(pickKey(0x2d), 0x2d);
  for (const vk of [0x74, 0x77, 0x79, 0x24, 0x13, undefined, '45']) assert.equal(pickKey(vk), 0, String(vk));
  assert.equal(droppedKeyNote(0x77), 'F8 is used by the game, pick another key.');
  assert.equal(droppedKeyNote(0), '');
});

test('motion from the telemetry sections', () => {
  const state = (v: unknown) => ({ sections: () => [{ name: 'actor', ageMs: 0, value: {} }, ...(v ? [{ name: 'vehicle', ageMs: 0, value: { state: v } }] : [])] });
  assert.equal(motionOf({ sections: () => [] }, T, false), null);
  const quiet = (ageMs: number) => ({ sections: () => [{ name: 'vehicle', ageMs, value: { state: { flight: { instruments: { speed: 100, heading: 45, altitude: 900 } } } } }] });
  assert.equal(motionOf(quiet(1900), T, false)!.heading, 45);
  assert.deepEqual([motionOf(quiet(4000), T, false)!.speed, motionOf(quiet(4000), T, false)!.heading], [100, null], 'a short dropout keeps the last frame, not its heading');
  assert.equal(motionOf(quiet(5000), T, false), null);
  assert.equal(motionOf(state(null), T, false)!.aboard, false);
  const m = motionOf(state({ flight: { state: {}, instruments: { speed: 120, heading: 90, altitude: 3.4e38, radar_altitude: 5 } } }), T, false)!;
  assert.deepEqual(m, { aboard: true, heading: 90, speed: 120, climb: 0, altitude: null, landed: false, quantum: false, above: 5 });
  assert.equal(motionOf(state({ flight: { instruments: { speed: 30_000 } } }), T, false)!.quantum, true);
  // the game sends the switch empty when it is off
  const coupled = (ifcs_coupled: unknown) => motionOf(state({ flight: { instruments: {}, settings: { ifcs_coupled } } }), T, false)!.coupled;
  assert.deepEqual([coupled({}), coupled({ active: true, enabled: true })], [false, true]);
});

test('the compass: heading, then the people and the nearest place when you are somewhere known', () => {
  assert.deepEqual(compassState({ strip: 'nose', heading: 42.04 }, null, null, [], T), { strip: 'nose', heading: 42, markers: [], more: 0 });
  const me = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 0, lon: 0, height: 0, estimate: false, error: 30, fixAt: T, near: { id: 'x', name: 'Test place', distance: 5000, bearing: 180 } };
  const other = (name: string, bodyId: string) => ({ key: name, name, kind: 'party' as const, system: 'stanton', bodyId, lat: 0, lon: 1, height: 0, estimate: false, stale: false });
  const s = compassState({ strip: 'nose', heading: 0 }, me, null, [other('Test_Ava', 'daymar'), other('Test_Bo', 'yela')], T);
  assert.deepEqual(s.markers.map((m) => [m.label, m.kind]), [['Test_Ava', 'party'], ['Test_Bo', 'party'], ['Test place', 'place']]);
  assert.equal(s.markers[0].bearing, 90);
});

test('with the change counter the same line copied again is a fresh reading, and our own try counts from the start', () => {
  let now = T, seq = 1, reads = 0;
  let clip = line(20, T);
  const s = new LocationService({
    readClipboard: () => clip, clipboardSeq: () => seq, enabled: () => true, gameRunning: () => true, streaming: () => true,
    motion: () => null, system: () => 'stanton', now: () => now, onRead: () => reads++,
  });
  const run = (ms: number) => { for (let t = 0; t < ms; t += POLL_MS) { now += POLL_MS; s.tick(); } };
  run(SETTLE_MS + 1000);
  assert.equal(s.position(), null, 'what lay there before is of unknown age');
  seq++;
  run(POLL_MS);
  const first = s.position()!.fixAt;
  run(2000);
  assert.equal(s.position()!.fixAt, first);
  seq++;
  run(POLL_MS);
  assert.ok(s.position()!.fixAt > first);
  assert.equal(reads, 2);
  s.forget();
  const p = pointOf(daymar, { lat: 10, lon: 0, height: 10 }, now);
  s.take(p, now);
  clip = 'something';
  assert.ok(s.position(), 'a reading our own try brought counts even before the first look');
});

test('every reading taken is handed on to be kept, as it was read', () => {
  const fixes: Fix[] = [];
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => null, system: () => 'stanton', onFix: (f) => fixes.push(f), now: () => T });
  const p = pointOf(daymar, { lat: 1, lon: 2, height: 10 }, T);
  s.take(p, T);
  assert.deepEqual(fixes, [{ ...p, at: T, system: 'stanton', body: 'daymar', carried: null }]);
  s.take(p, T + 5000);
  const c = fixes[1].carried!;
  assert.deepEqual([c.body, c.fixAt, Math.round(c.lat), Math.round(c.lon), c.course], ['daymar', T, 1, 2, null]);
});

test('off the display: the game\'s longitude as it is, and two looks settle the body\'s turn for typed readings too', () => {
  const said: [string, number][] = [];
  let now = T;
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => null, system: () => 'stanton', now: () => now, onTurnRead: (b, d) => said.push([b, d]) });
  // made up: our turn of this body is 3 degrees short of the game's
  const look = (at: number) => s.take(pointOf(daymar, { lat: 10, lon: 20, height: 10 }, at), at, pointOf(daymar, { lat: 10, lon: 17, height: 10 }, at));
  const typed = (at: number) => (s.take(pointOf(daymar, { lat: 10, lon: 17, height: 10 }, at), at), s.carried!.lon);
  look(T);
  assert.ok(Math.abs(s.carried!.lon - 20) < 1e-6 && s.carried!.checked);
  look(T + TURN_APART_MS - 1000);
  assert.equal(said.length, 0, 'too soon to agree');
  now = T + TURN_APART_MS;
  look(now);
  assert.deepEqual(said, [['daymar', 3]]);
  look(now + 1000);
  assert.ok(Math.abs(s.carried!.lon - 20) < 1e-6, 'nothing on top of the game\'s own');
  assert.ok(Math.abs(typed(now + 2000) - 20) < 1e-6, 'a typed reading is turned');
  assert.equal(said.length, 1);
});

test('a learned turn is kept across restarts, for that game version, until a reading says otherwise', () => {
  let saved: LearnedTurns = {};
  let version = '100';
  const dropped: string[] = [];
  const start = () => {
    const turns = turnStore({ read: () => saved, write: (all) => (saved = structuredClone(all)), game: () => ({ channel: 'LIVE', version }), now: () => T });
    return new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => null, system: () => 'stanton', now: () => T, turns, onTurnDropped: (b) => dropped.push(b) });
  };
  // made up: the game's longitude is 20, our sums make it 20 less `off`
  const look = (s: LocationService, at: number, off: number) => s.take(pointOf(daymar, { lat: 10, lon: 20, height: 10 }, at), at, pointOf(daymar, { lat: 10, lon: 20 - off, height: 10 }, at));
  const typed = (s: LocationService) => (s.take(pointOf(daymar, { lat: 10, lon: 17, height: 10 }, T), T), Math.round(s.carried!.lon));
  const first = start();
  look(first, T, 3);
  look(first, T + TURN_APART_MS, 3);
  assert.deepEqual(Object.keys(saved), ['LIVE:daymar']);
  assert.deepEqual([Math.round(saved['LIVE:daymar'].degrees), saved['LIVE:daymar'].game, saved['LIVE:daymar'].date.length], [3, '100', 10]);
  assert.equal(typed(start()), 20, 'after a restart');
  const again = start();
  look(again, T, 5);
  assert.deepEqual([dropped, saved], [['daymar'], {}], 'contradicted: thrown away');
  look(again, T + TURN_APART_MS, 5);
  assert.equal(Math.round(saved['LIVE:daymar'].degrees), 5);
  version = '101';
  assert.equal(typed(start()), 17, 'another game version');
  assert.deepEqual(saved, {});
});
