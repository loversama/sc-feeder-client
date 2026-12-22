import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import chokidar from 'chokidar';
import { paced, wholeLines } from '../../electron/modules/log-pace';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('only whole lines are taken', () => {
  const take = (s: string) => wholeLines(Buffer.from(s)).toString();
  assert.equal(take('one\ntwo\nthr'), 'one\ntwo\n');
  assert.equal(take('one\r\n'), 'one\r\n');
  assert.equal(take('half a line'), '');
  assert.equal(take(''), '');
});

test('the first change runs at once, the ones that follow are one run, a second apart', async () => {
  const runs: number[] = [];
  const p = paced(() => runs.push(performance.now()), 200);
  const t0 = performance.now();
  p.poke();
  await wait(20);
  assert.equal(runs.length, 1);
  for (let i = 0; i < 5; i++) p.poke();
  await wait(300);
  assert.equal(runs.length, 2);
  assert.ok(runs[1] - runs[0] >= 195, `${runs[1] - runs[0]}`);
  p.poke();
  p.stop();
  await wait(250);
  assert.equal(runs.length, 2, 'stopped');
  assert.ok(runs[0] - t0 < 100);
});

/** The watcher's settings (log-watcher.ts) on a file the game never leaves alone. */
for (const usePolling of [true, false]) {
  test(`lines written without a pause arrive within two seconds, each once and whole (polling ${usePolling})`, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pace-'));
    const log = path.join(dir, 'Game.log');
    fs.writeFileSync(log, '');
    let offset = 0;
    const seen: Array<{ n: number; late: number }> = [];
    const read = () => {
      const bytes = wholeLines(fs.readFileSync(log).subarray(offset));
      offset += bytes.length;
      for (const line of bytes.toString().split('\n').filter(Boolean)) {
        const [n, at, end] = line.split(' ');
        assert.equal(end, 'end', 'a whole line');
        seen.push({ n: Number(n), late: Date.now() - Number(at) });
      }
    };
    const changes = paced(read);
    const watcher = chokidar.watch(log, { persistent: true, ignoreInitial: true, usePolling, interval: 300 });
    watcher.on('change', () => changes.poke());
    await new Promise((r) => watcher.once('ready', r));
    let n = 0;
    const until = Date.now() + 3500;
    while (Date.now() < until) {
      // the end of a line arrives after its start
      fs.appendFileSync(log, `${n++} ${Date.now()} `);
      await wait(30);
      fs.appendFileSync(log, 'end\n');
      await wait(30);
    }
    const whileWriting = seen.length;
    await wait(1800);
    await watcher.close();
    changes.stop();
    fs.rmSync(dir, { recursive: true, force: true });
    assert.ok(whileWriting > n / 2, `${whileWriting} of ${n} during writing`);
    assert.deepEqual(seen.map((s) => s.n), [...Array(n).keys()]);
    assert.ok(Math.max(...seen.map((s) => s.late)) < 2000, `${Math.max(...seen.map((s) => s.late))} ms`);
  });
}
