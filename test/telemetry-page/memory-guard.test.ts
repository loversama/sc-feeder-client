import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createInputWatch, createMemoryGuard, restartWindow, tabName, type ProcessUse, type RestartIo } from '../../electron/modules/memory-guard';

const GB = 1024 * 1024;

function setup() {
  const w = { now: 0, lines: [] as string[], reloads: 0, shared: [] as boolean[], busy: false, mainPid: 9, popout: 0.2 * GB, gpu: 0.3 * GB };
  const guard = createMemoryGuard({
    processes: (): ProcessUse[] => [{ pid: 1, type: 'Browser', kb: 0.2 * GB, cpu: 0 }, { pid: 2, type: 'GPU', kb: w.gpu, cpu: 3 }, { pid: 3, type: 'Tab', kb: w.popout, cpu: 37.4 }],
    pages: () => [{ pid: 3, page: 'telemetry.html', window: 1 }, { pid: w.mainPid, page: 'web-content.html', window: 0 }],
    about: async () => 'tab Org, 5 canvases',
    drawing: () => 'compositing disabled_software',
    log: (l) => w.lines.push(l),
    busy: () => w.busy,
    restart: async (_window, shared) => void (w.reloads++, w.shared.push(shared)),
    now: () => w.now,
  });
  /** One check, 30 s after the one before. */
  const after = async (n = 1) => {
    while (n--) await guard.check(), (w.now += 30_000);
  };
  return { w, after, guard };
}

test('says nothing while the app is its usual size', async () => {
  const { w, after } = setup();
  await after(20);
  assert.deepEqual([w.lines, w.reloads], [[], 0]);
});

test('one line past the mark, naming the process, and no other for five minutes', async () => {
  const { w, after } = setup();
  w.popout = 1.6 * GB;
  await after(10);
  assert.deepEqual(w.lines, ['Memory high: 2150 MB in 3 processes. Biggest: Tab, telemetry.html (popped out), 1638 MB, 37 % CPU, tab Org, 5 canvases. Drawing: compositing disabled_software']);
  await after(1);
  assert.equal(w.lines.length, 2);
  assert.equal(w.reloads, 0);
});

test('loads the window again after 30 s above 2 GB, at most once in ten minutes', async () => {
  const { w, after } = setup();
  w.popout = 2.5 * GB;
  await after(1);
  assert.equal(w.reloads, 0);
  await after(1);
  assert.equal(w.reloads, 1);
  await after(19);
  assert.equal(w.reloads, 1);
  await after(2);
  assert.equal(w.reloads, 2);
});

test('a short peak does not reload, and a big graphics process is only said', async () => {
  const { w, after } = setup();
  w.popout = 2.5 * GB;
  await after(1);
  w.popout = 0.2 * GB;
  await after(1);
  w.popout = 2.5 * GB;
  await after(1);
  assert.equal(w.reloads, 0);
  w.popout = 0.2 * GB;
  w.gpu = 8 * GB;
  w.now += 5 * 60_000;
  await after(5);
  assert.equal(w.reloads, 0);
  assert.match(w.lines.at(-1)!, /Biggest: GPU, 8192 MB/);
});

test('each loss of the graphics process is one line with the reason and the count, up to a limit', () => {
  const { w, guard } = setup();
  guard.graphicsGone('crashed');
  guard.graphicsGone('killed');
  assert.deepEqual(w.lines, [
    'Graphics process gone (crashed), the first time since start. Drawing: compositing disabled_software',
    'Graphics process gone (killed), 2 times since start. Drawing: compositing disabled_software',
  ]);
  for (let i = 0; i < 50; i++) guard.graphicsGone('crashed');
  assert.equal(w.lines.length, 20);
});

test('two pages in one process: said so to the restart, and not under the player\'s hand', async () => {
  const { w, after } = setup();
  w.popout = 2.5 * GB;
  w.busy = true;
  await after(5);
  assert.equal(w.reloads, 0);
  w.busy = false;
  w.mainPid = 3;
  await after(1);
  assert.deepEqual(w.shared, [true]);
});

test('each separate window counts for itself: its own time, its own ten minutes, its own hand', async () => {
  const w = { now: 0, two: 0.2 * GB, three: 0.2 * GB, held: 0, did: [] as Array<[number, boolean]>, lines: [] as string[] };
  const guard = createMemoryGuard({
    processes: () => [{ pid: 12, type: 'Tab', kb: w.two, cpu: 1 }, { pid: 13, type: 'Tab', kb: w.three, cpu: 1 }],
    pages: () => [{ pid: 12, page: 'telemetry.html', window: 2 }, { pid: 13, page: 'telemetry.html', window: 3 }],
    about: async () => '',
    drawing: () => 'x',
    log: (l) => w.lines.push(l),
    busy: (n) => w.held === n,
    restart: async (n, shared) => void w.did.push([n, shared]),
    now: () => w.now,
  });
  const after = async (n: number) => {
    while (n--) await guard.check(), (w.now += 30_000);
  };
  w.two = 2.5 * GB;
  await after(2);
  assert.deepEqual(w.did, [[2, false]]);
  assert.match(w.lines.join('\n'), /telemetry\.html \(popped out 2\)[^]*Telemetry window 2 held 2560 MB/);
  // another one is not held back by the first one's ten minutes, but by the hand on it
  w.three = 2.5 * GB;
  w.held = 3;
  await after(3);
  assert.equal(w.did.length, 1);
  w.held = 2;
  await after(1);
  assert.deepEqual(w.did.at(-1), [3, false]);
});

test('a shared process is never ended; a page that does not load again is closed and opened', async () => {
  for (const [shared, loads, done] of [[false, true, ['end', 'reload']], [true, true, ['reload']], [true, false, ['reload', 'reopen']], [false, false, ['end', 'reload', 'reopen']]] as const) {
    const did: string[] = [];
    const io: RestartIo = { end: () => did.push('end'), gone: async () => true, reload: () => did.push('reload'), loaded: async () => loads, reopen: () => did.push('reopen') };
    await restartWindow(io, shared);
    assert.deepEqual(did, done, `shared ${shared}, loads ${loads}`);
  }
});

test('only the names of our own tabs are written', () => {
  assert.deepEqual(['Org', ' On foot ', 'Cams', 'Test_Ava', ''].map(tabName), ['org', 'on foot', 'cams', 'other', 'other']);
});

test('a held button and fresh typing count as the player\'s hand', () => {
  let now = 0;
  const input = createInputWatch(() => now);
  assert.equal(input.busy(), false);
  input.saw('mouseDown');
  assert.equal(input.busy(), true);
  input.saw('mouseUp');
  assert.equal(input.busy(), false);
  input.saw('keyDown');
  now = 4000;
  assert.equal(input.busy(), true);
  now = 6000;
  assert.equal(input.busy(), false);
  input.saw('mouseDown');
  now += 31_000;
  assert.equal(input.busy(), false, 'a button never let go does not hold for ever');
});
