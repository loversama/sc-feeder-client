import test from 'node:test';
import assert from 'node:assert/strict';
import { RouteKey, ROUTE_ANSWER_MS } from '../../electron/modules/location/route-key';
import type { RouteRun, RouteView } from '../../shared/location/route';

const T = 1_000_000;
function setup(view: Partial<RouteView> = {}, canAsk = true) {
  const run = { index: 0, status: 'running', next() { this.index++; } };
  const asked: number[] = [], log: string[] = [];
  const key = new RouteKey(() => (asked.push(1), canAsk), (line) => log.push(line));
  const v = { kind: 'ground', stage: 'go', confirm: false, ...view } as RouteView;
  const r = run as unknown as RouteRun;
  return { run, asked, log, key, press: (now = T) => key.press(r, v, now), tick: (fixAt: number | null, now: number) => key.tick(r, fixAt, now) };
}

test('route key: a step that waits for nothing moves on by hand, nothing is asked', () => {
  const s = setup();
  s.press();
  assert.deepEqual([s.run.index, s.asked.length], [1, 0]);
});

test('route key: waiting for a position it asks first, and the answer leaves the step to the position', () => {
  const s = setup({ confirm: true });
  s.press();
  assert.deepEqual([s.run.index, s.asked.length, s.key.waiting], [0, 1, true]);
  s.tick(T + 900, T + 1000);
  s.tick(T + 900, T + ROUTE_ANSWER_MS + 100);
  assert.deepEqual([s.run.index, s.key.waiting], [0, false]);
});

test('route key: without an answer the step is confirmed by hand after 3 s; an older reading is no answer', () => {
  const s = setup({ waiting: { busy: true, line: '' } });
  s.press();
  s.tick(T - 5000, T + ROUTE_ANSWER_MS - 100);
  assert.equal(s.run.index, 0);
  s.tick(T - 5000, T + ROUTE_ANSWER_MS);
  assert.deepEqual([s.run.index, s.key.waiting], [1, false]);
});

test('route key: pressed again, or where nothing can be asked, it moves on at once; a gate too, and then asks', () => {
  const twice = setup({ confirm: true });
  twice.press();
  twice.press(T + 500);
  assert.deepEqual([twice.run.index, twice.asked.length], [1, 1]);
  const off = setup({ confirm: true }, false);
  off.press();
  assert.equal(off.run.index, 1);
  const gate = setup({ confirm: true, kind: 'gate' });
  gate.press();
  assert.deepEqual([gate.run.index, gate.asked.length], [1, 1]);
});

test('route key: one key for both is one order: it asks, and no step moves beside the question', () => {
  const still = setup();
  still.key.press(still.run as unknown as RouteRun, { kind: 'ground', stage: 'go', confirm: false } as RouteView, T, true);
  assert.deepEqual([still.run.index, still.asked.length], [0, 1]);
  const waits = setup();
  const view = { kind: 'ground', stage: 'go', confirm: true } as RouteView;
  waits.key.press(waits.run as unknown as RouteRun, view, T, true);
  waits.key.press(waits.run as unknown as RouteRun, view, T + 500, true);
  assert.deepEqual([waits.run.index, waits.asked.length, waits.key.waiting], [0, 1, true]);
});
