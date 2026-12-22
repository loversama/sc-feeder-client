/** Made-up monitor sets. Electron's own behaviour with mixed scaling on Windows is not covered here. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findMonitor, isReachable, printOf, readPlace, resolvePlace, takePlace, minimumFor, type Monitor, type Rect } from '../../shared/window-places';

const mon = (id: number, label: string, b: [number, number, number, number], o: Partial<Monitor> = {}): Monitor => {
  const bounds: Rect = { x: b[0], y: b[1], width: b[2], height: b[3] };
  return { id, label, bounds, workArea: { ...bounds, height: bounds.height - 40 }, scaleFactor: 1, ...o };
};
const MAIN = mon(1, 'ACME 27', [0, 0, 2560, 1440], { primary: true });
const LEFT = mon(2, 'Side 24', [-1920, 200, 1920, 1080]);
const TALL = mon(3, 'Side 24 V', [2560, -400, 1080, 1920]);
const SET = [MAIN, LEFT, TALL];
const none = { maximized: false, fullScreen: false, onTop: false };
const R = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
const inside = (r: Rect, m: Monitor) => r.x >= m.workArea.x && r.y >= m.workArea.y && r.x + r.width <= m.workArea.x + m.workArea.width && r.y + r.height <= m.workArea.y + m.workArea.height;

test('same setup: exactly where it was, also left of and above zero', () => {
  for (const b of [R(100, 100, 1200, 800), R(-1800, 260, 900, 700), R(2600, -380, 1000, 1800)]) {
    const r = resolvePlace(takePlace(b, none, SET), SET);
    assert.deepEqual([r.bounds, r.displaced], [b, false]);
  }
});

test('ids changed and another order: still its own monitor', () => {
  const b = R(-1800, 260, 900, 700);
  const again = [{ ...TALL, id: 77 }, { ...LEFT, id: 1 }, { ...MAIN, id: 2 }];
  assert.deepEqual(resolvePlace(takePlace(b, none, SET), again).bounds, b, 'the id of the main monitor now belongs to the left one');
});

test('monitor gone: fully visible on the main one; back again: exactly the old place', () => {
  const b = R(2600, -380, 1000, 1800);
  const p = takePlace(b, none, SET);
  const away = resolvePlace(p, [MAIN, LEFT]);
  assert.equal(away.displaced, true);
  assert.ok(inside(away.bounds, MAIN), JSON.stringify(away.bounds));
  assert.deepEqual(resolvePlace(p, SET), { ...resolvePlace(p, SET), bounds: b, displaced: false });
});

test('monitors rearranged: follows its monitor', () => {
  const p = takePlace(R(-1800, 260, 900, 700), none, SET);
  const moved = { ...LEFT, bounds: { ...LEFT.bounds, x: 2560, y: 0 }, workArea: { ...LEFT.workArea, x: 2560, y: 0 } };
  assert.deepEqual(resolvePlace(p, [MAIN, moved]).bounds, R(2680, 60, 900, 700));
});

test('two of the same model: told apart by position, then by id', () => {
  const a = mon(1, 'Twin', [0, 0, 1920, 1080], { primary: true });
  const b = mon(2, 'Twin', [1920, 0, 1920, 1080]);
  assert.equal(findMonitor(printOf(b), [{ ...a, id: 2 }, { ...b, id: 1 }])?.bounds.x, 1920);
  assert.equal(findMonitor(printOf(b), [{ ...a, bounds: R(0, 1080, 1920, 1080) }, { ...b, bounds: R(0, 0, 1920, 1080) }])?.id, 2);
});

test('scaling or rotation changed: same monitor, fitted into it', () => {
  const p = takePlace(R(1500, 700, 1000, 690), none, SET);
  const scaled: Monitor = { ...MAIN, scaleFactor: 1.5, bounds: R(0, 0, 1707, 960), workArea: R(0, 0, 1707, 920) };
  const r = resolvePlace(p, [scaled]);
  assert.equal(r.displaced, false);
  assert.ok(inside(r.bounds, scaled), JSON.stringify(r.bounds));
  const turned: Monitor = { ...LEFT, bounds: R(-1080, 0, 1080, 1920), workArea: R(-1080, 0, 1080, 1880) };
  const q = resolvePlace(takePlace(R(-1900, 210, 1800, 900), none, SET), [MAIN, turned]);
  assert.equal(q.monitor.id, LEFT.id);
  assert.ok(inside(q.bounds, turned), JSON.stringify(q.bounds));
});

test('a monitor without a name: needs its size and its id or position; a stranger is not taken for it', () => {
  const p = printOf(mon(5, '', [1920, 0, 1920, 1080]));
  assert.equal(findMonitor(p, [mon(9, '', [1920, 0, 1920, 1080])])?.id, 9);
  assert.equal(findMonitor(p, [mon(5, '', [0, 0, 1920, 1080])])?.id, 5);
  assert.equal(findMonitor(p, [mon(9, '', [0, 0, 1920, 1080])]), null);
  assert.equal(findMonitor(p, [mon(5, '', [1920, 0, 2560, 1440])]), null, 'same id, other panel');
  assert.equal(findMonitor(printOf(LEFT), [mon(2, 'Other', [-1920, 200, 1920, 1080])]), null, 'same id, place and size, other name');
});

test('maximised: its monitor is the one it fills, and it comes back there', () => {
  const p = takePlace(R(100, 100, 1200, 800), { ...none, maximized: true }, SET, LEFT);
  const r = resolvePlace(p, SET);
  assert.equal(r.monitor.id, LEFT.id);
  assert.ok(inside(r.bounds, LEFT), 'the normal size is on that monitor too, so maximising stays there');
});

test('never out of reach: hanging over an edge is kept, a lost title bar is not', () => {
  const over = R(2300, 100, 900, 700);
  assert.deepEqual(resolvePlace(takePlace(over, none, [MAIN]), [MAIN]).bounds, over);
  for (const b of [R(2555, 100, 900, 700), R(100, 1430, 900, 700), R(100, -300, 900, 700), R(-5000, -5000, 900, 700)]) {
    const r = resolvePlace(takePlace(b, none, [MAIN]), [MAIN]);
    assert.ok(isReachable(r.bounds, [MAIN]), `${JSON.stringify(b)} -> ${JSON.stringify(r.bounds)}`);
  }
  const huge = resolvePlace(takePlace(R(0, 0, 2560, 1400), none, SET), [LEFT]);
  assert.ok(inside(huge.bounds, LEFT), 'larger than the monitor that is left');
});

test('a damaged file is ignored', () => {
  for (const x of [null, {}, { x: 1 }, { ...takePlace(R(0, 0, 900, 700), none, SET), width: 'wide' }, { ...takePlace(R(0, 0, 900, 700), none, SET), monitor: null }, { ...takePlace(R(0, 0, 900, 700), none, SET), x: NaN }]) assert.equal(readPlace(x), null);
  const p = takePlace(R(0, 0, 900, 700), { ...none, onTop: true }, SET);
  assert.deepEqual(readPlace(JSON.parse(JSON.stringify(p))), p);
});

test('settings window: first place is centred on the given monitor, sized to it, never below the minimum', async () => {
  const { settingsDefaultBounds, SETTINGS_MIN } = await import('../../shared/settings-window');
  const big = settingsDefaultBounds(MAIN.workArea);
  assert.ok(inside(big, MAIN), 'on the main window monitor');
  assert.deepEqual([big.width, big.height], [1040, 780], '2560x1400 work area: the largest default');
  assert.equal(big.x + big.width / 2, MAIN.workArea.x + MAIN.workArea.width / 2, 'centred');
  const left = settingsDefaultBounds(LEFT.workArea);
  assert.ok(inside(left, LEFT), 'a monitor left of zero: placed on it');
  assert.deepEqual([left.width, left.height], [1040, 780]);
  const small = settingsDefaultBounds(R(0, 0, 800, 560));
  assert.deepEqual([small.width, small.height], [760, 520], 'a small work area: fits it with a margin');
  const tiny = settingsDefaultBounds(R(0, 0, 600, 400));
  assert.deepEqual([tiny.width, tiny.height], [SETTINGS_MIN.width, SETTINGS_MIN.height], 'never below the minimum');
});

test('settings window: a saved place smaller than the minimum grows to it', () => {
  const r = resolvePlace(takePlace(R(100, 100, 500, 400), none, SET), SET, { width: 640, height: 480 });
  assert.deepEqual([r.bounds.width, r.bounds.height], [640, 480]);
});

test('a window saved smaller than the smallest size grows and stays on its monitor', () => {
  const min = { width: 600, height: 700 };
  const r = resolvePlace(takePlace(R(1900, 1100, 400, 270), none, [MAIN]), [MAIN], min);
  assert.deepEqual([r.bounds.width, r.bounds.height], [600, 700]);
  assert.ok(inside(r.bounds, MAIN), JSON.stringify(r.bounds));
});

test('the smallest size never exceeds the screen', () => {
  assert.deepEqual(minimumFor({ width: 600, height: 700 }, { width: 1366, height: 728 }), { width: 600, height: 700 });
  assert.deepEqual(minimumFor({ width: 600, height: 700 }, { width: 911, height: 473 }), { width: 600, height: 473 });
  const small = mon(9, 'Laptop', [0, 0, 911, 513], { primary: true });
  const r = resolvePlace(takePlace(R(0, 0, 400, 270), none, [small]), [small], { width: 420, height: 600 });
  assert.ok(inside(r.bounds, small), JSON.stringify(r.bounds));
});
