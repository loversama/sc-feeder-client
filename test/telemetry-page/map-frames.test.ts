import { test } from 'node:test';
import assert from 'node:assert/strict';
import session from '../telemetry/fixtures/session.json';
import { encodeFull } from '../telemetry/full-frame';
import { decodeLocal } from '../../electron/modules/telemetry/local-schema';
import { LocalTelemetry } from '../../electron/modules/telemetry/local-telemetry';
import { expandSession, type SessionFixture } from '../../shared/telemetry/replay';
import { MapFrames, type MapFrame } from '../../shared/telemetry/map-frames';

const frames = expandSession(session as unknown as SessionFixture);
const T0 = 1_800_000_000_000;
const MOVING = 'QUANTUM_TRAVEL_STATE_TRAVELING';
function replay(from: number, to: number): MapFrame[] {
  const l = new LocalTelemetry();
  const m = new MapFrames();
  return frames.filter((x) => x.t >= from * 1000 && x.t <= to * 1000).flatMap((f) => {
    l.apply(decodeLocal(encodeFull(f.frame, f.local)), T0 + f.t);
    const x = l.mapFrame(T0 + f.t);
    return x ? m.push(x) : [];
  });
}

for (const [name, from, to, target] of [['a third of a second, to Port Tressler', 485, 530, 'RR_MIC_LEO'], ['32 seconds, without a destination', 530, 600, undefined]] as const) {
  test(`recorded jump (${name}): the page sees its start and its very last frame`, () => {
    const sent = replay(from, to);
    const jump = sent.filter((f) => f.quantum?.state === MOVING);
    assert.ok(jump.length >= 2);
    const total = Math.max(...jump.map((f) => f.quantum!.remainingM ?? 0));
    const last = jump.at(-1)!.quantum!;
    assert.ok(last.remainingM! / total < 0.03 && last.etaSeconds! < 2.5, `${last.remainingM} of ${total}`);
    assert.ok(jump.every((f) => f.quantum!.destination?.id === target));
    assert.ok(sent.every((f, i) => !i || f.at >= sent[i - 1].at), 'in order');
    const moving = jump.slice(1, -1);
    assert.ok(moving.every((f, i) => !i || f.at - moving[i - 1].at >= 250), 'at most four a second');
  });
}

test('only where you are and the jump: nothing about law, crime, contract, character or ship', () => {
  for (const f of replay(0, 800)) {
    assert.deepEqual(Object.keys(f).sort(), ['at', 'place', 'quantum', 'v']);
    for (const p of f.place) assert.deepEqual(Object.keys(p).sort(), ['id', 'name']);
    for (const k of Object.keys(f.quantum ?? {})) assert.ok(['state', 'destination', 'etaSeconds', 'remainingM'].includes(k), k);
  }
});

test('standing still: one every five seconds, a new place at once', () => {
  const m = new MapFrames();
  const f = (at: number, id = 'A'): MapFrame => ({ v: 1, at, place: [{ id, name: id }], quantum: null });
  assert.deepEqual([0, 50, 3000, 4999, 5000, 5050].flatMap((t) => m.push(f(t))).map((x) => x.at), [0, 5000]);
  assert.deepEqual(m.push(f(5100, 'B')).map((x) => x.at), [5100]);
  m.reset();
  assert.equal(m.push(f(5150, 'B')).length, 1, 'the page came back');
});

test('own ship and vitals: a change alone goes out at most once a second; boarding or getting up at once', () => {
  const m = new MapFrames();
  const ship = (hull: number, shields: number, className = 'TEST_Ship') => ({ className, name: 'Test Ship', hull, shields, faces: [shields, shields, shields, shields], facesKnown: true });
  const f = (at: number, x: Partial<MapFrame> = {}): MapFrame => ({ v: 1, at, place: [{ id: 'A', name: 'A' }], quantum: null, ...x });
  const sent = [f(0, { ship: ship(100, 80) }), f(300, { ship: ship(100, 82) }), f(900, { ship: ship(100, 84) }), f(1000, { ship: ship(100, 85) }), f(1400, { ship: ship(100, 85) }), f(1500, { ship: ship(100, 85, 'TEST_Other') }), f(1600, { foot: { health: 100, heartRate: 70, downed: false, dead: false } })]
    .flatMap((x) => m.push(x)).map((x) => x.at);
  assert.deepEqual(sent, [0, 1000, 1500, 1600]);
  // unchanged: still the five-second heartbeat, so the map's idle cost stays where it was
  const n = new MapFrames();
  assert.deepEqual([0, 1000, 2000, 4999, 5000].flatMap((t) => n.push(f(t, { ship: ship(100, 85) }))).map((x) => x.at), [0, 5000]);
});

test('the own position goes at the game\'s pace while it changes, seldom while still, and at once when it is gone', () => {
  const at = (t: number, lat: number | null): MapFrame => ({ v: 1, at: t, place: [], quantum: null, exact: lat === null ? null : { at: new Date(t).toISOString(), fixAt: new Date(0).toISOString(), lat } });
  const m = new MapFrames();
  assert.equal(m.push(at(0, 1)).length, 1);
  assert.equal(m.push(at(50, 2)).length, 0);
  assert.equal(m.push(at(260, 3)).length, 1);
  assert.equal(m.push(at(1000, 3)).length, 0, 'still: only its time moved on');
  assert.equal(m.push(at(5300, 3)).length, 1);
  assert.deepEqual(m.push(at(5350, null)).map((f) => f.exact), [null]);
});

test('the ship\'s gear, boost, mode and a hit go out at once; speed and height ride along', () => {
  const m = new MapFrames();
  const ship = { className: 'Test', name: 'Test', hull: 100, shields: 90, faces: [90, 90], facesKnown: true, gear: 'up' as const, speed: 100, agl: 50 };
  const frame = (at: number, more: object = {}) => ({ v: 1 as const, at, place: [], quantum: null, ship: { ...ship, ...more } });
  assert.equal(m.push(frame(0)).length, 1);
  assert.equal(m.push(frame(50, { speed: 140, agl: 20 })).length, 0);
  assert.equal(m.push(frame(2000, { speed: 150 })).length, 0, 'speed alone waits for the next still frame');
  assert.equal(m.push(frame(2050, { gear: 'lowering' }))[0]!.ship!.gear, 'lowering');
  assert.equal(m.push(frame(2100, { gear: 'lowering', boost: true })).length, 1);
  assert.equal(m.push(frame(2150, { gear: 'lowering', boost: true, mode: 'scm' })).length, 1);
  const on = { gear: 'lowering', boost: true, mode: 'scm' };
  assert.equal(m.push(frame(2200, { ...on, shields: 89 })).length, 0, 'recharging or a graze waits');
  assert.equal(m.push(frame(2250, { ...on, shields: 70 })).length, 1);
  assert.equal(m.push(frame(2300, { ...on, shields: 70, faces: [40, 90] })).length, 1);
});
