import test from 'node:test';
import assert from 'node:assert/strict';
import { beatSeen, onBeatClock } from '../../src/telemetry/parts/beat-clock';

test('hearts have a timer only while somebody looks at the page', (t) => {
  (globalThis as any).document = { createElement: () => ({ getContext: () => null }) };
  let running = 0;
  const [set, clear] = [globalThis.setInterval, globalThis.clearInterval];
  let tick = () => {};
  globalThis.setInterval = ((fn: () => void) => (running++, (tick = fn), 1)) as any;
  globalThis.clearInterval = ((id: unknown) => void (id && running--)) as any;
  t.after(() => ((globalThis.setInterval = set), (globalThis.clearInterval = clear), delete (globalThis as any).document));

  const page = Symbol();
  const wall = Symbol();
  let beats = 0;
  const stop = onBeatClock(() => beats++);
  assert.equal(running, 1);
  beatSeen(page, false);
  assert.equal(running, 0, 'not looking: no timer');
  beatSeen(wall, false);
  beatSeen(page, true);
  assert.equal(running, 0, 'one of two still does not look');
  beatSeen(wall, true);
  assert.equal(running, 1);
  tick();
  assert.equal(beats, 1, 'looking again: it goes on');

  beatSeen(page, false);
  const late = onBeatClock(() => {});
  assert.equal(running, 0, 'a heart that appears while nobody looks starts no timer');
  beatSeen(page, true);
  stop();
  late();
  assert.equal(running, 0, 'no hearts, no timer');
});
