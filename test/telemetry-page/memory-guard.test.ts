import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryGuard, type ProcessUse } from '../../electron/modules/memory-guard';

const GB = 1024 * 1024;

function setup() {
  const w = { now: 0, lines: [] as string[], reloads: 0, popout: 0.2 * GB, gpu: 0.3 * GB };
  const guard = createMemoryGuard({
    processes: (): ProcessUse[] => [{ pid: 1, type: 'Browser', kb: 0.2 * GB, cpu: 0 }, { pid: 2, type: 'GPU', kb: w.gpu, cpu: 3 }, { pid: 3, type: 'Tab', kb: w.popout, cpu: 37.4 }],
    pages: () => [{ pid: 3, page: 'telemetry.html', popout: true }],
    about: async () => 'tab Org, 5 canvases',
    drawing: () => 'compositing disabled_software',
    log: (l) => w.lines.push(l),
    reload: () => w.reloads++,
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
