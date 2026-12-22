import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paced, wholeLines } from '../../electron/modules/log-pace';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('only whole lines are taken', () => {
  const take = (s: string) => wholeLines(Buffer.from(s)).toString();
  assert.equal(take('one\ntwo\nthr'), 'one\ntwo\n');
  assert.equal(take('one\r\n'), 'one\r\n');
  assert.equal(take('half a line'), '');
  assert.equal(take(''), '');
});

test('the first change runs at once, later ones at most once per interval, then once more', async () => {
  const runs: number[] = [];
  const p = paced(() => runs.push(performance.now()), 200);
  p.poke();
  await wait(20);
  assert.equal(runs.length, 1);
  for (let i = 0; i < 5; i++) p.poke();
  await wait(700);
  assert.equal(runs.length, 3, 'one for the five, one after them, then quiet');
  assert.ok(runs[1] - runs[0] >= 195 && runs[2] - runs[1] >= 195);
  p.poke();
  p.stop();
  await wait(300);
  assert.equal(runs.length, 3, 'stopped');
});
