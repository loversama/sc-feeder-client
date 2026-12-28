import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AWAY_MS, HOLD_MS, KEEP_MS, mapKeyFor, type Front, type MapKeyProblem } from '../../shared/location/map-key';
import { MapOverlay, type OverlayWindow } from '../../electron/modules/location/map-overlay';

const DEL = 0x2e, INS = 0x2d, SCROLL = 0x91;

test('the key: only offered ones; one VOIDLOG already uses is not taken', () => {
  assert.deepEqual(mapKeyFor(DEL, [INS]), { vk: DEL, problem: '' });
  assert.deepEqual(mapKeyFor(0, [INS]), { vk: 0, problem: '' });
  assert.deepEqual(mapKeyFor('M'.charCodeAt(0), []), { vk: 0, problem: '' });
  assert.deepEqual(mapKeyFor(DEL, [DEL]), { vk: SCROLL, problem: '' });
  assert.deepEqual(mapKeyFor(DEL, [DEL, SCROLL]), { vk: 0, problem: 'used' });
  assert.deepEqual(mapKeyFor(INS, [INS]), { vk: 0, problem: 'used' });
});

function rig() {
  const world = { now: 1000, running: true, front: 'game' as Front, full: false, vk: DEL, held: false, windows: 0, closed: 0, typing: false, refuse: false, log: [] as string[], notes: [] as MapKeyProblem[] };
  let shown = false, focused = false, gone = true;
  const win: OverlayWindow = {
    showInactive: () => { shown = true; world.log.push('show'); },
    hide: () => { shown = false; world.log.push('hide'); },
    focus: () => { world.log.push('focus'); if (!world.refuse) { focused = true; world.front = 'map'; } },
    blur: () => { focused = false; world.log.push('blur'); },
    destroy: () => { gone = true; shown = false; world.log.push('destroy'); },
    isFocused: () => focused,
    isVisible: () => shown,
    isDestroyed: () => gone,
  };
  const overlay = new MapOverlay({
    running: () => world.running,
    down: (vk) => vk === world.vk && world.held,
    front: () => world.front,
    fullScreen: () => world.full,
    key: () => ({ vk: world.vk, problem: '' }),
    create: () => { world.windows++; gone = false; return win; },
    note: (p) => world.notes.push(p),
    typing: () => world.typing,
    closed: () => world.closed++,
    now: () => world.now,
  });
  const look = (after = 50) => { world.now += after; overlay.look(); };
  const tap = () => { world.held = true; look(); world.held = false; look(); };
  const hold = () => { world.held = true; look(); look(HOLD_MS); look(); world.held = false; look(); };
  return { world, look, tap, hold, click: () => { focused = true; world.front = 'map'; look(); }, shown: () => shown };
}

test('no window before the key is pressed in the game; elsewhere the key does nothing', () => {
  const { world, look, tap } = rig();
  look(); look();
  world.front = 'other'; tap();
  world.front = 'game'; world.running = false; tap();
  assert.equal(world.windows, 0);
});

test('a tap opens it to look at and the next closes it; no focus is taken', () => {
  const { world, look, tap, shown } = rig();
  tap();
  assert.equal(shown(), true);
  tap();
  assert.equal(shown(), false);
  tap();
  assert.equal(shown(), true);
  assert.equal(world.windows, 1);
  assert.ok(!world.log.includes('blur') && !world.log.includes('focus'));
});

test('held, it takes the focus once, whether it was open or not, and stays open; the next tap gives it back', () => {
  for (const openFirst of [false, true]) {
    const { world, tap, hold, shown } = rig();
    if (openFirst) tap();
    hold();
    assert.equal(shown(), true);
    assert.equal(world.log.filter((x) => x === 'focus').length, 1);
    world.log.length = 0;
    tap();
    assert.deepEqual(world.log, ['blur', 'hide']);
  }
});

test('focus refused by Windows: the map stays open to look at, and a tap still closes it', () => {
  const { world, tap, hold, shown } = rig();
  world.refuse = true; hold();
  assert.equal(shown(), true);
  tap();
  assert.equal(shown(), false);
});

test('in a text field of the focused map the key belongs to the text', () => {
  const { world, tap, hold, click, shown } = rig();
  tap(); click();
  world.typing = true; tap(); hold();
  assert.equal(shown(), true);
  world.typing = false; tap();
  assert.equal(shown(), false);
});

test('after a click the keyboard is given back before it hides, by the key or by a click in the game', () => {
  const byKey = rig();
  byKey.tap(); byKey.click();
  byKey.world.log.length = 0;
  byKey.tap();
  assert.deepEqual(byKey.world.log, ['blur', 'hide']);
  assert.equal(byKey.world.closed, 1);
  const beside = rig();
  beside.tap(); beside.click();
  beside.world.front = 'game'; beside.look();
  assert.equal(beside.shown(), false);
});

test('it goes when something else stays in front, and its memory after a few minutes', () => {
  const { world, look, tap, shown } = rig();
  tap();
  world.front = 'other'; look();
  assert.equal(shown(), true);
  look(AWAY_MS);
  assert.equal(shown(), false);
  world.front = 'game'; look(KEEP_MS - 1000);
  assert.ok(!world.log.includes('destroy'));
  look(2000);
  assert.ok(world.log.includes('destroy'));
  tap();
  assert.equal(world.windows, 2);
});

test('with the game gone, or the key set to None, nothing is left', () => {
  for (const end of [(w: ReturnType<typeof rig>['world']) => (w.running = false), (w: ReturnType<typeof rig>['world']) => (w.vk = 0)]) {
    const { world, look, tap } = rig();
    tap();
    end(world); look();
    assert.equal(world.log.at(-1), 'destroy');
  }
});

test('real full screen: no window, and it says why', () => {
  const { world, tap } = rig();
  world.full = true; tap();
  assert.equal(world.windows, 0);
  assert.deepEqual(world.notes, ['fullscreen']);
});
