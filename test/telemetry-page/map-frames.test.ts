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
