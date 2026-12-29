/** The command into the chat, and where it may be tried while nothing proves that the chat opens. Made-up keys. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COMMAND, OPEN_MS, SCAN, sendShowLocation, type Keys } from '../../electron/modules/location/typer';
import { AutoAsk, ONCE_MORE_TEXT, STOPPED_TEXT, type AutoDeps } from '../../electron/modules/location/auto-ask';
import { ctrlGuard } from '../../electron/modules/location/ctrl-guard';

const V = 0x2f;
const E = [`${SCAN.enter}d`, `${SCAN.enter}u`];
/** Ctrl down, V down and up, Ctrl up. */
const P = [`${SCAN.ctrl}d`, `${V}d`, `${V}u`, `${SCAN.ctrl}u`];

type World = {
  /** A letter of the player's is down from this moment after Enter. */
  keyAt?: number;
};

function world(w: World) {
  const o = { now: 0, pressed: [] as string[], pastes: 0, pastedAt: 0, entered: null as number | null, clip: 'mine', seq: 1 };
  const after = () => (o.entered === null ? -1 : o.now - o.entered);
  const keys: Keys = {
    send(scan, up) {
      o.pressed.push(`${scan}${up ? 'u' : 'd'}`);
      if (!up && scan === SCAN.enter) o.entered ??= o.now;
      if (!up && scan === V) (o.pastes++), (o.pastedAt = after());
      return true;
    },
    pasteScan: () => V,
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
  const { o, keys } = world({});
  assert.equal(await sendShowLocation(keys), 'typed');
  assert.deepEqual(o.pressed, [...E, ...P, ...E]);
  assert.ok(o.pastedAt >= OPEN_MS);
});

function auto(w: World, kind: 'standing' | 'foot' | 'flying' | 'space', answers = true) {
  const made = world(w);
  const { o, keys } = made;
  const status: string[] = [];
  let answered = 0;
  const state = { now: 1_000_000, kind: kind as string, running: true, arrivedAt: null as number | null };
  const deps: AutoDeps = {
    keys: {
      ...keys,
      send(scan, up) {
        const ok = keys.send(scan, up);
        // the game answers the Enter that sends
        if (answers && up && scan === SCAN.enter && o.pastes > answered && o.clip === COMMAND) (o.clip = 'Coordinates: x:1 y:2 z:3'), o.seq++, (answered = o.pastes);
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
    take: () => true,
    ignoreClipboard: () => undefined,
    status: (t) => status.push(t),
    log: () => undefined,
  };
  return { a: new AutoAsk(deps), o, status, state };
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
    const g = auto({}, kind);
    await run(g, 120_000);
    assert.deepEqual(g.o.pressed, [], kind);
    g.state.kind = 'standing';
    await run(g, 10_000);
    assert.equal(g.o.pastes, 1);
  }
});

test('not known: the own position key still works in flight, it is their order', async () => {
  const g = auto({}, 'flying');
  g.a.askOnce();
  await g.a.tick();
  assert.equal(g.o.pastes, 1);
});

{
  test(`unanswered: one try per occasion, and never a stop for the whole session`, async () => {
    const g = auto({}, 'standing', false);
    await run(g, 600_000);
    const one = g.o.pressed.length;
    assert.ok(one > 0);
    assert.equal(g.status.at(-1), ONCE_MORE_TEXT);
    // a landing
    g.state.kind = 'flying';
    await run(g, 60_000);
    g.state.kind = 'standing';
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, one * 2);
    assert.equal(g.status.at(-1), STOPPED_TEXT);
    // an arrival by quantum jump
    g.state.arrivedAt = g.state.now;
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, one * 3);
    // up from the seat and back into it
    g.state.kind = 'foot';
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, one * 3, 'nothing on foot after an unanswered try');
    g.state.kind = 'standing';
    await run(g, 600_000);
    assert.equal(g.o.pressed.length, one * 4);
  });
}

test('not known, on foot: nothing until the chat has answered in this session, and one unanswered try ends that', async () => {
  const fresh = auto({}, 'foot');
  await run(fresh, 600_000);
  assert.deepEqual(fresh.o.pressed, []);
  for (const proof of ['seat', 'own /showlocation', 'own key'] as const) {
    const g = auto({}, proof === 'seat' ? 'standing' : 'foot');
    if (proof === 'own /showlocation') g.a.playerRead();
    if (proof === 'own key') g.a.askOnce();
    await run(g, 2000);
    g.state.kind = 'foot';
    const before = g.o.pastes;
    await run(g, 600_000);
    assert.ok(g.o.pastes > before, proof);
  }
  // the game no longer answers: Ctrl goes out on foot at most once
  const w = {};
  const g = auto(w, 'foot', false);
  g.a.playerRead();
  await run(g, 3_600_000);
  assert.equal(g.o.pastes, 1);
  g.state.arrivedAt = g.state.now;
  await run(g, 600_000);
  g.state.kind = 'foot';
  await run(g, 600_000);
  assert.equal(g.o.pastes, 1, 'an arrival gives no proof back');
});

/** Every key event with the time since the first. */
async function timed(w: World) {
  const { o, keys } = world(w);
  const at: string[] = [];
  const send = keys.send;
  keys.send = (scan, up) => (at.push(`${scan}${up ? 'u' : 'd'} ${o.now}`), send(scan, up));
  await sendShowLocation(keys);
  return at;
}

test('the key timing: every key held 30 ms, Ctrl around V, 400 ms after Enter, 100 ms after the paste', async () => {
  const [ed, eu, cd, vd, vu, cu] = [`${SCAN.enter}d`, `${SCAN.enter}u`, `${SCAN.ctrl}d`, `${V}d`, `${V}u`, `${SCAN.ctrl}u`];
  assert.deepEqual(await timed({}), [`${ed} 0`, `${eu} 30`, `${cd} 430`, `${vd} 430`, `${vu} 460`, `${cu} 460`, `${ed} 560`, `${eu} 590`]);
});

test('a game that reads its keys only every 33 ms gets the whole command', async () => {
  {
    for (let phase = 0; phase < 33; phase += 3) {
      const { o, keys } = world({});
      const queue: [number, boolean][] = [];
      let ctrl = false, open = false, ready = false, box = '';
      const sent: string[] = [];
      let next = phase;
      /** One frame: the box takes text from the frame after it opened; keys are read in the order they came. */
      const frame = () => {
        ready = open;
        for (const [scan, up] of queue.splice(0)) {
          if (scan === SCAN.ctrl) ctrl = !up;
          else if (!up && scan === V && ctrl && ready) box += o.clip;
          else if (!up && scan === SCAN.enter) {
            if (open) sent.push(box);
            open = !open;
            box = '';
          }
        }
      };
      const send = keys.send;
      keys.send = (scan, up) => (queue.push([scan, up]), send(scan, up));
      keys.sleep = async (ms) => {
        for (o.now += ms; next <= o.now; next += 33) frame();
      };
      assert.equal(await sendShowLocation(keys), 'typed');
      await keys.sleep(100);
      assert.deepEqual(sent, [COMMAND], `frame at ${phase}`);
    }
  }
});

test('Ctrl left down by a run that died is let go at the next start, and only then', () => {
  for (const [noted, held, released] of [[true, true, 1], [true, false, 0], [false, true, 0]] as const) {
    let note: boolean = noted;
    const sent: string[] = [];
    const send = ctrlGuard((scan, up) => (sent.push(`${scan}${up ? 'u' : 'd'}`), true), () => held, { there: () => note, set: (d) => (note = d) });
    assert.equal(sent.length, released);
    assert.equal(note, false);
    send(SCAN.ctrl, false);
    assert.equal(note, true);
    send(SCAN.ctrl, true);
    assert.equal(note, false);
  }
});

