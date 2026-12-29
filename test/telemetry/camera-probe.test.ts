import { test } from 'node:test';
import assert from 'node:assert/strict';
import protobuf from 'protobufjs';
import { loadTelemetryRoot, TELEMETRY_PACKAGE } from '../../electron/modules/telemetry/telemetry-client';
import { localFrameType } from '../../electron/modules/telemetry/local-schema';
import { CameraProbe, compare, startCameraProbe } from '../../electron/modules/telemetry/camera-probe';

const types = [loadTelemetryRoot().lookupType(`${TELEMETRY_PACKAGE}.TelemetryStreamResponse`), localFrameType()];

/** A frame: actor (6) > state (2), with known fields and ones nobody knows. */
function frame(o: { seated?: boolean; view?: number; id?: number; text?: string; speed?: number; menu?: boolean } = {}): Uint8Array {
  const w = protobuf.Writer.create();
  w.uint32((6 << 3) | 2).fork().uint32((2 << 3) | 2).fork();
  if (o.seated) w.uint32(1 << 3).uint32(3);
  w.uint32((4 << 3) | 0).uint32(12345); // the wallet: known, a number, never looked at
  w.uint32((9 << 3) | 2).string(o.text ?? 'Test_Ava'); // a name field we don't know
  if (o.view) w.uint32(20 << 3).uint32(o.view);
  if (o.id) w.uint32(21 << 3).uint32(o.id);
  if (o.speed !== undefined) w.uint32((22 << 3) | 5).float(o.speed);
  w.ldelim().ldelim();
  if (o.menu !== undefined) { w.uint32((9 << 3) | 2).fork(); if (o.menu) w.uint32(2 << 3).bool(true); w.ldelim(); }
  return w.finish();
}

test('a field nobody knows that changes is named by its number; small ones with old and new', () => {
  const changes = compare([frame({ speed: 1.5 })], [frame({ view: 1, speed: 9 })], types);
  assert.deepEqual(changes.sort((a, b) => a.path.localeCompare(b.path)), [
    { path: 'actor.state.#20', kind: 'whole', from: 0, to: 1 },
    { path: 'actor.state.#22', kind: 'number' },
  ]);
});

test('yes/no and choices we know are told; texts, ids and other numbers never', () => {
  const changes = compare([frame({ id: 4_000_000, text: 'Test_Ava', menu: false })], [frame({ id: 4_000_001, text: 'Test_Bo', seated: true, menu: true })], types);
  const by = Object.fromEntries(changes.map((c) => [c.path, c]));
  assert.deepEqual(by['actor.state.locomotion'], { path: 'actor.state.locomotion', kind: 'choice', from: 0, to: 3 });
  assert.deepEqual(by['game.menu'], { path: 'game.menu', kind: 'flag', from: 0, to: 1 });
  assert.deepEqual(by['actor.state.#21'], { path: 'actor.state.#21', kind: 'whole', from: '>64', to: '>64' });
  assert.deepEqual(by['actor.state.#9'], { path: 'actor.state.#9', kind: 'text' });
  assert.ok(!/Test_|4000000|12345/.test(JSON.stringify(changes)));
});

test('presses are counted apart from the control moments, and what follows the key comes first', () => {
  let out = '';
  const probe = new CameraProbe(types, (j) => (out = j), () => 0);
  let view = 0, speed = 0, t = 0;
  const run = (ms: number) => { for (const end = t + ms; t < end; t += 100) probe.frame(frame({ view, speed: (speed += 1) }), t); };
  run(3000);
  for (let i = 0; i < 4; i++) {
    probe.press(t);
    run(300);
    view = view ? 0 : 1;
    run(15_000);
  }
  const r = JSON.parse(out);
  assert.equal(r.presses, 4);
  assert.ok(r.controls >= 6);
  assert.equal(Object.keys(r.fields)[0], 'actor.state.#20');
  assert.deepEqual([r.fields['actor.state.#20'].presses, r.fields['actor.state.#20'].controls], [4, 0]);
  assert.deepEqual(r.fields['actor.state.#20'].seen, ['0>1', '1>0', '0>1', '1>0']);
  assert.equal(r.fields['actor.state.#22'].controls, r.controls);
});

test('a released build gets no probe: no hook on the frames, no key read', () => {
  const service = { onRaw: null as null | ((raw: Uint8Array, now: number) => void) };
  let timers = 0;
  const deps = { file: '/nowhere', types, service, keys: { down: () => assert.fail('a key was read') as never }, gameInFront: () => true, every: () => timers++ };
  assert.equal(startCameraProbe(false, deps), null);
  assert.equal(service.onRaw, null);
  assert.equal(timers, 0);
  assert.ok(startCameraProbe(true, deps));
  assert.ok(service.onRaw);
});
