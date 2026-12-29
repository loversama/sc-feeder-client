/** Nothing is pasted, and nothing more pressed, unless the chat box is seen. Made-up keys and screen. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND, LATE_MS, OPEN_MS, SCAN, SEEN_MS, sendShowLocation, type Keys } from '../../electron/modules/location/typer';
import { AutoAsk, STOPPED_TEXT, UNREADABLE_TEXT, UNSEEN_TEXT, type AutoDeps } from '../../electron/modules/location/auto-ask';

const V = 0x2f;
const E = [`${SCAN.enter}d`, `${SCAN.enter}u`];

type World = {
  /** When after our first Enter the box shows; Infinity: never. */
  showsAt: number;
  learned?: boolean;
  unreadable?: boolean;
  /** A letter of the player's is down from this moment after Enter. */
  keyAt?: number;
};

function world(w: World) {
  const o = { now: 0, pressed: [] as string[], pastes: 0, missed: 0, entered: null as number | null, clip: 'mine', seq: 1 };
  const after = () => (o.entered === null ? -1 : o.now - o.entered);
  const keys: Keys = {
    send(scan, up) {
      o.pressed.push(`${scan}${up ? 'u' : 'd'}`);
      if (!up && scan === SCAN.enter) o.entered ??= o.now;
      return true;
    },
    paste() {
      o.pastes++;
      o.pressed.push('paste');
      return true;
    },
    pasteScan: () => V,
    chat: async () => (w.unreadable ? 'unreadable' : {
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
  assert.deepEqual(o.pressed, [...E, 'paste', ...E]);
  assert.ok(o.now >= OPEN_MS);
});

test('seen late but in time: pasted only then', async () => {
  const { o, keys } = world({ showsAt: SEEN_MS - 200 });
  assert.equal(await sendShowLocation(keys), 'typed');
  assert.equal(o.pastes, 1);
  assert.ok(o.now >= SEEN_MS - 200);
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

test('broken off: the closing Enter only for a box that is seen', async () => {
  const unseen = world({ showsAt: Infinity, keyAt: 100 });
  assert.equal(await sendShowLocation(unseen.keys), 'interrupted');
  assert.deepEqual(unseen.o.pressed, E);
  const seen = world({ showsAt: 0, keyAt: 100 });
  assert.equal(await sendShowLocation(seen.keys), 'interrupted');
  assert.deepEqual(seen.o.pressed, [...E, ...E]);
  // not learned yet, the box only assumed: nothing more either
  const blind = world({ showsAt: 0, keyAt: 100, learned: false });
  assert.equal(await sendShowLocation(blind.keys), 'interrupted');
  assert.deepEqual(blind.o.pressed, E);
});

test('a screen that cannot be read: no key, the clipboard untouched', async () => {
  const { o, keys } = world({ showsAt: 0, unreadable: true });
  assert.equal(await sendShowLocation(keys), 'unreadable');
  assert.deepEqual([o.pressed, o.clip], [[], 'mine']);
});

function auto(w: World, kind: 'standing' | 'foot' | 'flying' | 'space', answers = true) {
  const made = world(w);
  const { o, keys } = made;
  const status: string[] = [];
  let lessons = 0;
  const state = { now: 1_000_000, kind };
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
    gameRunning: () => true,
    situation: (now) => ({ gapS: 30, liveSince: 0, fixAt: null, position: null, situation: state.kind, standingSince: now - 1000, arrivedAt: null, inTown: false }),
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

test('not learned: no key while flying, the own key included; standing it tries and learns', async () => {
  for (const kind of ['flying', 'space'] as const) {
    const g = auto({ showsAt: 0, learned: false }, kind);
    await g.a.tick();
    g.a.askOnce();
    await g.a.tick();
    assert.deepEqual(g.o.pressed, [], kind);
    g.state.kind = 'standing' as never;
    g.state.now += 1000;
    g.a.askOnce();
    await g.a.tick();
    assert.equal(g.o.pastes, 1);
    assert.equal(g.lessons(), 1);
  }
});

test('not learned and unanswered: one try, no lesson, stopped', async () => {
  const g = auto({ showsAt: 0, learned: false }, 'foot', false);
  for (let i = 0; i < 5; i++) {
    await g.a.tick();
    g.state.now += 300_000;
  }
  assert.equal(g.o.pastes, 1);
  assert.equal(g.lessons(), 0);
  assert.equal(g.status.at(-1), STOPPED_TEXT);
});

test('the box not seen: stopped, said so, nothing tried again', async () => {
  const g = auto({ showsAt: Infinity }, 'standing');
  for (let i = 0; i < 5; i++) {
    await g.a.tick();
    g.state.now += 300_000;
  }
  assert.deepEqual(g.o.pressed, E);
  assert.equal(g.status.at(-1), UNSEEN_TEXT);
});

test('the screen unreadable: said, and looked at again a minute later, never a key', async () => {
  const g = auto({ showsAt: 0, unreadable: true }, 'standing');
  for (let i = 0; i < 3; i++) {
    await g.a.tick();
    g.state.now += 61_000;
  }
  assert.deepEqual(g.o.pressed, []);
  assert.equal(g.status.at(-1), UNREADABLE_TEXT);
});
