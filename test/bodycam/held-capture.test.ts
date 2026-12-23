/**
 * Windows graphics memory (electron/electron#55180): every capture session, also a window thumbnail, leaves memory
 * behind. So the window list carries no pictures there and ONE stream is kept, however many pictures are taken.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HeldCapture, OPEN_RETRY_MS } from '../../electron/modules/held-capture';
import { CaptureGate } from '../../electron/modules/capture-gate';
import { BodycamSharer, type BodycamDeps, type CamImage, type CamSource } from '../../electron/modules/bodycam';

function held(fail: () => boolean = () => false) {
  const log: string[] = [];
  let now = 0;
  const h = new HeldCapture({
    now: () => now,
    open: async (id) => {
      log.push(`open ${id}`);
      if (fail()) throw new Error('no');
    },
    close: () => log.push('close'),
  });
  return { h, log, pass: (ms: number) => (now += ms) };
}

test('the same window is opened once; another window replaces it; release closes once', async () => {
  const { h, log } = held();
  for (let i = 0; i < 100; i++) await h.ensure('window:1:0');
  assert.deepEqual(log, ['open window:1:0']);
  await h.ensure('window:2:0');
  h.release();
  h.release();
  assert.deepEqual(log, ['open window:1:0', 'close', 'open window:2:0', 'close']);
});

test('two callers at once share one open', async () => {
  const { h, log } = held();
  await Promise.all([h.ensure('window:1:0'), h.ensure('window:1:0')]);
  assert.deepEqual(log, ['open window:1:0']);
});

test('released while opening: it does not stay open', async () => {
  const { h, log } = held();
  const opening = h.ensure('window:1:0');
  h.release();
  await assert.rejects(opening, /no longer wanted/);
  assert.equal(h.sourceId, null);
  assert.deepEqual(log, ['open window:1:0', 'close']);
});

test('a failing open is retried rarely and then not at all, until the body cam is switched on again', async () => {
  const { h, log, pass } = held(() => true);
  // a try every second for two hours
  for (let s = 0; s < 7200; s++) {
    await h.ensure('window:1:0').catch(() => {});
    pass(1000);
  }
  assert.equal(log.length, OPEN_RETRY_MS.length + 1);
  h.reset();
  await assert.rejects(h.ensure('window:1:0'));
  assert.equal(log.length, OPEN_RETRY_MS.length + 2);
});

test('a stream that keeps ending right after opening is not opened at picture rate', async () => {
  const { h, log, pass } = held();
  for (let s = 0; s < 7200; s += 15) {
    await h.ensure('window:1:0').then(() => h.drop(), () => {});
    pass(15_000);
  }
  assert.equal(log.filter((l) => l.startsWith('open')).length, OPEN_RETRY_MS.length + 1);
});

test('a picture from the stream forgets earlier failures', async () => {
  let fail = true;
  const { h, pass } = held(() => fail);
  await h.ensure('window:1:0').catch(() => {});
  fail = false;
  pass(OPEN_RETRY_MS[0]);
  await h.ensure('window:1:0');
  h.worked();
  h.drop();
  pass(OPEN_RETRY_MS[0]);
  await h.ensure('window:1:0');
});

test('Windows: the list is never asked for pictures, whoever asks; other systems unchanged', async () => {
  for (const [platform, want] of [['win32', { width: 0, height: 0 }], ['linux', { width: 16, height: 9 }]] as const) {
    let asked: any;
    const gate = new CaptureGate<any, CamSource>({ platform, env: { DISPLAY: ':0' }, argv: [], getSources: async (o) => ((asked = o), []) });
    await gate.sources({ types: ['window'], thumbnailSize: { width: 16, height: 9 }, fetchWindowIcons: false });
    assert.deepEqual(asked.thumbnailSize, want, platform);
  }
});

test('nothing but the gate lists windows', () => {
  const dir = path.join(process.cwd(), 'electron');
  const users = (fs.readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && /desktopCapturer\.getSources\(/.test(fs.readFileSync(path.join(dir, f), 'utf8')));
  assert.deepEqual(users.map((f) => path.basename(f)), ['bodycam-manager.ts']);
});

const picture = (): CamImage => ({ isEmpty: () => false, getSize: () => ({ width: 640, height: 360 }), toBitmap: () => Buffer.from(Array.from({ length: 4000 }, (_, i) => (i * 31) & 0xff)), toJPEG: () => Buffer.alloc(1000, 1) });
const noPicture: CamImage = { isEmpty: () => true, getSize: () => ({ width: 0, height: 0 }), toBitmap: () => Buffer.alloc(0), toJPEG: () => Buffer.alloc(0) };

function sharer(over: Partial<BodycamDeps> = {}, sources: CamSource[] = [{ id: 'window:2:0', name: 'Star Citizen', thumbnail: noPicture }]) {
  const seen = { stills: [] as string[], released: 0, uploads: 0 };
  const s = new BodycamSharer({
    getSettings: () => ({ enabled: true, intervalSec: 15, orgs: ['A'] }),
    isGameWindow: async () => true,
    isGameRunning: () => true,
    isOnline: () => true,
    getWindowSources: async () => sources,
    still: async (id) => (seen.stills.push(id), picture()),
    releaseStill: () => seen.released++,
    upload: async () => (seen.uploads++, { ok: true }),
    setTimer: () => 0,
    ...over,
  });
  return { s, seen };
}

test('the picture comes from the kept stream of the verified window, the list needs none', async () => {
  const { s, seen } = sharer();
  assert.equal((await s.tick()).state, 'sharing');
  assert.deepEqual(seen.stills, ['window:2:0']);
  assert.equal(seen.uploads, 1);
});

test('no stream for a window that is not the game, or with two of the title', async () => {
  const not = sharer({ isGameWindow: async () => false });
  await not.s.tick();
  const two = sharer({}, [{ id: 'window:2:0', name: 'Star Citizen', thumbnail: noPicture }, { id: 'window:3:0', name: 'Star Citizen', thumbnail: noPicture }]);
  await two.s.tick();
  const gone = sharer({}, []); // minimised or closed: not in the list
  await gone.s.tick();
  assert.deepEqual([...not.seen.stills, ...two.seen.stills, ...gone.seen.stills], []);
  assert.equal(not.seen.uploads + two.seen.uploads + gone.seen.uploads, 0);
});

test('game closed or sharing stopped: the stream is let go', async () => {
  const closed = sharer({ isGameRunning: () => false });
  await closed.s.tick();
  assert.equal(closed.seen.released, 1);
  const off = sharer();
  off.s.stop();
  assert.equal(off.seen.released, 1);
});

test('switched off while the picture was being taken: nothing is sent', async () => {
  const made = sharer({ still: async () => (made.s.stop(), picture()) });
  await made.s.tick();
  assert.equal(made.seen.uploads, 0);
});
