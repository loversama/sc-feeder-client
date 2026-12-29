/** Nothing is pasted, and nothing more pressed, unless the chat box is seen. Made-up keys and screen. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BLIND_MS, COMMAND, LATE_MS, OPEN_MS, SCAN, SEEN_MS, sendShowLocation, type Keys } from '../../electron/modules/location/typer';
import { AutoAsk, ONCE_MORE_TEXT, STOPPED_TEXT, type AutoDeps } from '../../electron/modules/location/auto-ask';

const V = 0x2f;
const E = [`${SCAN.enter}d`, `${SCAN.enter}u`];
/** Ctrl down, V down and up, Ctrl up. */
const P = [`${SCAN.ctrl}d`, `${V}d`, `${V}u`, `${SCAN.ctrl}u`];

type World = {
  /** When after our first Enter the box shows; Infinity: never. */
  showsAt: number;
  /** false: never learned, or the screen can't be read. */
  learned?: boolean;
  /** A letter of the player's is down from this moment after Enter. */
  keyAt?: number;
};

function world(w: World) {
  const o = { now: 0, pressed: [] as string[], pastes: 0, pastedAt: 0, missed: 0, entered: null as number | null, clip: 'mine', seq: 1 };
  const after = () => (o.entered === null ? -1 : o.now - o.entered);
  const keys: Keys = {
    send(scan, up) {
      o.pressed.push(`${scan}${up ? 'u' : 'd'}`);
      if (!up && scan === SCAN.enter) o.entered ??= o.now;
      if (!up && scan === V) (o.pastes++), (o.pastedAt = after());
      return true;
    },
    pasteScan: () => V,
    chat: async () => ({
      learned: w.learned ?? true,
      seen: async () => !(w.learned ?? true) || after() >= w.showsAt,
      missed: () => void o.missed++,
    }),
    gameInFront: () => true,
    anyHeld: () => w.keyAt !== undefined && after() >= w.keyAt,
    clipboardSeq: () => o.seq,
    writeClipboard: (t) => ((o.clip = t), void o.seq++),
    now: () => o.now,
    sleep: async (ms) => void (o.now += ms),
  };
  return { o, keys };
}

test('seen at once: pasted, and not before the usual pause', async () => {
  const { o, keys } = world({ showsAt: 0 });
  assert.equal(await sendShowLocation(keys), 'typed');
  assert.deepEqual(o.pressed, [...E, ...P, ...E]);
  assert.ok(o.pastedAt >= OPEN_MS);
});

test('seen late but in time: pasted only then', async () => {
  const { o, keys } = world({ showsAt: SEEN_MS - 150 });
  assert.equal(await sendShowLocation(keys), 'typed');
  assert.equal(o.pastes, 1);
  assert.ok(o.pastedAt >= SEEN_MS - 150);
});

test('never seen: our first Enter and not one key more', async () => {
  const { o, keys } = world({ showsAt: Infinity });
  assert.equal(await sendShowLocation(keys), 'unseen');
  assert.deepEqual(o.pressed, E);
  assert.equal(o.missed, 1);
});

test('shows up too late to paste into: shut with one Enter', async () => {
  const { o, keys } = world({ showsAt: (SEEN_MS + LATE_MS) / 2 });
  assert.equal(await sendShowLocation(keys), 'unseen');
  assert.deepEqual(o.pressed, [...E, ...E]);
});

test('broken off, box known: the closing Enter only for a box that is seen', async () => {
  const unseen = world({ showsAt: Infinity, keyAt: 100 });
  assert.equal(await sendShowLocation(unseen.keys), 'interrupted');
  assert.deepEqual(unseen.o.pressed, E);
  const seen = world({ showsAt: 0, keyAt: 100 });
  assert.equal(await sendShowLocation(seen.keys), 'interrupted');
  assert.deepEqual(seen.o.pressed, [...E, ...E]);
});

test('box not known: waited for longer, and broken off it is shut at once', async () => {
  const on = world({ showsAt: 0, learned: false });
  assert.equal(await sendShowLocation(on.keys), 'typed');
  assert.ok(on.o.pastedAt >= BLIND_MS);
  const off = world({ showsAt: 0, learned: false, keyAt: 100 });
  assert.equal(await sendShowLocation(off.keys), 'interrupted');
  assert.deepEqual(off.o.pressed, [...E, ...E]);
  assert.ok(off.o.now < BLIND_MS);
});

test('box not known and no trust allowed: no key, the clipboard untouched', async () => {
  const { o, keys } = world({ showsAt: 0, learned: false });
  assert.equal(await sendShowLocation(keys, undefined, false), 'not learned');
  assert.deepEqual([o.pressed, o.clip], [[], 'mine']);
});

function auto(w: World, kind: 'standing' | 'foot' | 'flying' | 'space', answers = true) {
  const made = world(w);
  const { o, keys } = made;
  const status: string[] = [];
  let lessons = 0;
  const state = { now: 1_000_000, kind: kind as string, running: true, arrivedAt: null as number | null };
  const deps: AutoDeps = {
    keys: {
      ...keys,
      send(scan, up) {
        const ok = keys.send(scan, up);
        // the game answers the Enter that sends
        if (answers && up && scan === SCAN.enter && o.pastes && o.clip === COMMAND) (o.clip = 'Coordinates: x:1 y:2 z:3'), o.seq++;
        return ok;
      },
      down: () => false,
      capsLock: () => false,
    },
    now: () => state.now,
    on: () => true,
    gameRunning: () => state.running,
    situation: (now) => ({ gapS: 30, liveSince: 0, fixAt: null, position: null, situation: state.kind as never, standingSince: now - 1000, arrivedAt: state.arrivedAt, inTown: false }),
    moment: () => ({ menu: false, down: false, lastFightAt: null, landing: false, jumping: false }),
    readClipboard: () => o.clip,
    saveClipboard: () => ({ restore: () => void (o.clip = 'mine') }),
    clipboardPrivate: () => false,
    clipboardEmpty: () => o.clip === '',
    chatLearned: () => w.learned ?? true,
    chatLesson: () => void lessons++,
    take: () => true,
    ignoreClipboard: () => undefined,
    status: (t) => status.push(t),
    log: () => undefined,
  };
  return { a: new AutoAsk(deps), o, status, state, lessons: () => lessons };
}

/** Ticks for this long, a second at a time. */
async function run(g: ReturnType<typeof auto>, ms: number) {
  for (let t = 0; t < ms; t += 1000) {
    g.state.now += 1000;
    await g.a.tick();
  }
}

test('not known: nothing on its own while flying; standing it tries and learns', async () => {
  for (const kind of ['flying', 'space'] as const) {
    const g = auto({ showsAt: 0, learned: false }, kind);
    await run(g, 120_000);
    assert.deepEqual(g.o.pressed, [], kind);
    g.state.kind = 'standing';
    await run(g, 10_000);
    assert.equal(g.o.pastes, 1);
    assert.equal(g.lessons(), 1);
  }
});

test('not known: the own position key still works in flight, it is their order', async () => {
  const g = auto({ showsAt: 0, learned: false }, 'flying');
  g.a.askOnce();
  await g.a.tick();
  assert.equal(g.o.pastes, 1);
});

test('known: the own key too pastes only into a box it sees', async () => {
  const g = auto({ showsAt: Infinity }, 'flying');
  g.a.askOnce();
  await g.a.tick();
  assert.deepEqual(g.o.pressed, E);
  assert.equal(g.status.at(-1), ONCE_MORE_TEXT);
});

for (const [name, w] of [['unanswered', { showsAt: 0 }], ['unseen', { showsAt: Infinity }]] as const) {
  test(`${name}: one more try after the next landing, then no more this game session`, async () => {
    const g = auto(w, 'standing', false);
    await run(g, 600_000);
    const first = g.o.pressed.length;
    assert.ok(first > 0);
    assert.equal(g.status.at(-1), ONCE_MORE_TEXT);
    g.state.kind = 'flying';
    await run(g, 60_000);
    g.state.kind = 'standing';
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, first * 2);
    assert.equal(g.status.at(-1), STOPPED_TEXT);
    g.state.kind = 'flying';
    await run(g, 60_000);
    g.state.kind = 'standing';
    g.state.arrivedAt = g.state.now;
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, first * 2);
    // a new game session starts clean
    g.state.running = false;
    await run(g, 2000);
    g.state.running = true;
    await run(g, 60_000);
    assert.ok(g.o.pressed.length > first * 2);
  });
}

test('unanswered: an arrival brings the one more try as well', async () => {
  const g = auto({ showsAt: 0 }, 'standing', false);
  await run(g, 600_000);
  assert.equal(g.o.pastes, 1);
  g.state.arrivedAt = g.state.now;
  await run(g, 600_000);
  assert.equal(g.o.pastes, 2);
});
