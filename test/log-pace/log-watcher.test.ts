/** The real log watcher on a file written like the game writes it. */
import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startWatchingLogFile, stopWatchingLogFile } from '../../electron/modules/log-watcher';
import { seen } from './stubs';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'watch-'));
after(async () => {
  await stopWatchingLogFile();
  fs.rmSync(dir, { recursive: true, force: true });
});

let files = 0;
/** A log with its first line, watched. */
async function watched(game = 'one', first = '') {
  await stopWatchingLogFile();
  seen.log = path.join(dir, `Game${++files}.log`);
  fs.writeFileSync(seen.log, `<2031-01-01> start of ${game}\n${first}`);
  seen.parsed = [];
  seen.uploads = [];
  seen.parseMs = 0;
  await startWatchingLogFile();
  await wait(100);
}
const lines = () => seen.parsed.join('').split('\n').filter(Boolean).slice(1);
const numbered = (from: number, to: number, tag = 'line') => Array.from({ length: to - from }, (_, i) => `${tag} ${from + i}`);
/** Loaded machines are slow: wait for the result, not for a fixed time. */
async function until(done: () => boolean) {
  for (const give = Date.now() + 15_000; !done() && Date.now() < give; ) await wait(50);
}

/** Writes a line every 50 ms; returns how long each line waited and how many reads were made while writing. */
async function writer(ms: number) {
  const written: number[] = [];
  const delays: number[] = [];
  let have = 0;
  const take = () => {
    const n = lines().length;
    while (have < n) delays.push(performance.now() - written[have++]);
  };
  const timer = setInterval(take, 10);
  for (const end = performance.now() + ms; performance.now() < end; await wait(50)) {
    written.push(performance.now());
    fs.appendFileSync(seen.log, `line ${written.length - 1}\n`);
  }
  const reads = seen.parsed.length - 1;
  await until(() => lines().length >= written.length);
  take();
  clearInterval(timer);
  return { count: written.length, reads, worst: Math.max(...delays) };
}

for (const platform of ['linux', 'win32'] as const) {
  const real = process.platform;
  test(`a writer that never pauses: read while it writes, each line once, about one read a second (${platform})`, async (t) => {
    Object.defineProperty(process, 'platform', { value: platform }); // win32 watches by polling
    try {
      await watched();
      const r = await writer(5000);
      t.diagnostic(`${r.count} lines, worst delay ${Math.round(r.worst)} ms, ${r.reads} reads in 5 s`);
      assert.deepEqual(lines(), numbered(0, r.count));
      assert.ok(r.reads >= 1, 'nothing was read while the file was being written');
      assert.ok(r.reads <= 7, `${r.reads} reads in 5 s`);
      assert.equal(seen.uploads.join('').split('\n').filter(Boolean).length, r.count + 1);
    } finally {
      Object.defineProperty(process, 'platform', { value: real });
    }
  });
}

test('a line split in the middle of a character arrives once, whole', async () => {
  await watched();
  const bytes = Buffer.from('name Zoë ✓ end\n');
  const cut = bytes.indexOf(0xc3) + 1; // half of the ë
  fs.appendFileSync(seen.log, bytes.subarray(0, cut));
  await wait(1500);
  assert.deepEqual(lines(), []);
  fs.appendFileSync(seen.log, bytes.subarray(cut));
  await until(() => lines().length > 0);
  assert.deepEqual(lines(), ['name Zoë ✓ end']);
});

test('the last lines of a burst are read without another write', async () => {
  await watched();
  for (let i = 0; i < 20; i++) {
    fs.appendFileSync(seen.log, `line ${i}\n`);
    await wait(i % 2 ? 1 : 15);
  }
  await until(() => lines().length >= 20);
  assert.deepEqual(lines(), numbered(0, 20));
});

for (const [how, replace] of [
  ['truncated to something shorter', (text: string) => fs.writeFileSync(seen.log, text)],
  ['moved away and started again', (text: string) => { fs.renameSync(seen.log, `${seen.log}.bak`); fs.writeFileSync(seen.log, text); }],
  ['replaced by a longer one', (text: string) => { fs.writeFileSync(`${seen.log}.new`, text + 'x'.repeat(5000) + '\n'); fs.renameSync(`${seen.log}.new`, seen.log); }],
] as const) {
  test(`the log ${how} in the middle of a burst: the new one is read from its start`, async () => {
    await watched();
    for (let i = 0; i < 30; i++) {
      fs.appendFileSync(seen.log, `old ${i}\n`);
      await wait(50);
    }
    replace('<2031-01-02> start of two\nnew 0\n');
    for (let i = 1; i < 30; i++) {
      await wait(50);
      fs.appendFileSync(seen.log, `new ${i}\n`);
    }
    await until(() => lines().includes('new 29'));
    const all = lines();
    assert.deepEqual(all.filter((l) => l.startsWith('new')), numbered(0, 30, 'new'));
    const old = all.filter((l) => l.startsWith('old'));
    assert.deepEqual(old, numbered(0, old.length, 'old'), 'no old line twice or out of order');
    assert.equal(all.filter((l) => l.includes('start of two')).length, 1);
  });
}

test('watching starts again while a read is being parsed: every line of the log once', async () => {
  const many = numbered(0, 5000).join('\n') + '\n';
  for (const ms of [0, 5, 50, 150]) {
    await watched('one', many);
    seen.parseMs = 200;
    fs.appendFileSync(seen.log, 'line 5000\n');
    await wait(ms);
    const again = startWatchingLogFile();
    seen.parsed = [];
    await again;
    fs.appendFileSync(seen.log, 'line 5001\n');
    await until(() => lines().includes('line 5001'));
    seen.parseMs = 0;
    await wait(1300);
    // a read that was already running may have finished its parse first; count from the start of the last reading
    const from = seen.parsed.map((p) => p.startsWith('<2031')).lastIndexOf(true);
    assert.deepEqual(seen.parsed.slice(from).join('').split('\n').filter(Boolean).slice(1), numbered(0, 5002), `started again after ${ms} ms`);
  }
});

test('lines written while a piece is being parsed wait for their turn, in order', async () => {
  await watched();
  seen.parseMs = 400;
  seen.most = 0;
  for (let i = 0; i < 60; i++) {
    fs.appendFileSync(seen.log, `line ${i}\n`);
    await wait(40);
  }
  await until(() => lines().length >= 60);
  seen.parseMs = 0;
  assert.equal(seen.most, 1, 'two reads were parsed side by side');
  assert.deepEqual(lines(), numbered(0, 60));
});

test('watching stops while a read is being parsed: nothing of it is sent and the position stays', async () => {
  await watched();
  await until(() => seen.positions.length > 0);
  seen.parseMs = 1500;
  seen.uploads = [];
  seen.positions = [];
  fs.appendFileSync(seen.log, 'line 0\n');
  await until(() => lines().length > 0);
  await stopWatchingLogFile();
  await wait(1800);
  seen.parseMs = 0;
  assert.deepEqual(seen.uploads, []);
  assert.deepEqual(seen.positions, []);
});
