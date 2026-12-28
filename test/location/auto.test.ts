import { OTHER_APP, otherTypist } from '../../shared/location/other-app';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { needAsk, clampGap, type AskInput } from '../../shared/location/ask';
import { DUE_AFTER_MS, isDue, STUCK_MS } from '../../shared/location/good-moment';
import { badMoment, GUESS_MS, KeyWatch, VK, type MomentInput } from '../../shared/location/moment';
import { sendShowLocation, SCAN, COMMAND, type Keys } from '../../electron/modules/location/typer';
import { AutoAsk, NO_FOLDER, ORDER_KEYS_MS, HELD_SAY_MS, HELD_TEXT, STOPPED_TEXT, type AutoDeps } from '../../electron/modules/location/auto-ask';

import { inTown } from '../../electron/modules/location/in-town';
import { ASKING_FORMATS, namedOnce, noteAllows, PRIVATE_FORMATS, readOpenText, saveClipboard } from '../../electron/modules/location/clipboard-guard';
import { PositionSender, type Position, type Source } from '../../electron/modules/location/position-sender';

const T = 1_000_000_000;
const V = 0x2f;
const LINE = 'Coordinates: x:1000.5 y:-2000 z:30';

const base: AskInput = { now: T, gapS: 30, liveSince: T - 60_000, lastAskAt: null, fixAt: null, position: null, situation: 'standing', standingSince: T - 5000, arrivedAt: null, inTown: false };

test('need: the first one comes after telemetry has been live a while', () => {
  assert.equal(needAsk({ ...base, liveSince: T - 10_000 }), null);
  assert.equal(needAsk(base), 'first');
});

test('need: never sooner than the gap, which stays between 10 and 30 s', () => {
  assert.equal(needAsk({ ...base, lastAskAt: T - 29_000 }), null);
  assert.equal(needAsk({ ...base, lastAskAt: T - 31_000 }), 'first');
  assert.equal(needAsk({ ...base, gapS: 10, lastAskAt: T - 11_000 }), 'first');
  assert.deepEqual([clampGap(1), clampGap(99), clampGap('x')], [10, 30, 30]);
});

test('need: one reading where the ship stands, then none until it moves', () => {
  const position = { error: 30, height: 0 };
  assert.equal(needAsk({ ...base, position, fixAt: T - 60_000 }), 'standing');
  assert.equal(needAsk({ ...base, position, fixAt: T - 1000 }), null);
  // landed so long that the position has ended: asked again, so the player stays on the exact map
  assert.equal(needAsk({ ...base, fixAt: T - 31 * 60_000, standingSince: T - 40 * 60_000 }), 'lost');
});

test('need: none during a jump, one after it', () => {
  assert.equal(needAsk({ ...base, situation: 'quantum' }), null);
  assert.equal(needAsk({ ...base, situation: 'space', fixAt: T - 60_000, arrivedAt: T - 1000 }), 'arrived');
});

test('need: flying by how loose the estimate is, open space seldom', () => {
  const flying = { ...base, situation: 'flying' as const, fixAt: T - 60_000 };
  assert.equal(needAsk({ ...flying, position: { error: 150, height: 1000 } }), null);
  assert.equal(needAsk({ ...flying, position: { error: 250, height: 1000 } }), 'loose');
  assert.equal(needAsk({ ...flying, position: { error: 900, height: 40_000 } }), null);
  assert.equal(needAsk(flying), 'lost');
  const near = { error: 4000, height: 0 };
  assert.equal(needAsk({ ...base, situation: 'space', fixAt: T - 29_000, position: near }), null);
  assert.equal(needAsk({ ...base, situation: 'space', fixAt: T - 60_000 }), 'lost');
  assert.equal(needAsk({ ...base, situation: 'space', fixAt: T - 121_000, position: near }), 'space');
});

test('need: on foot every 30 s, not inside a station or city', () => {
  const foot = { ...base, situation: 'foot' as const, fixAt: T - 31_000 };
  assert.equal(needAsk(foot), 'foot');
  assert.equal(needAsk({ ...foot, inTown: true }), null);
  assert.equal(needAsk({ ...foot, inTown: true, fixAt: null }), 'first', 'one first reading there');
});

test('auto: after a quick take-off one first try in open flight, not while landing or fighting, and it stops without an answer', async () => {
  const { a, f, state, status } = auto({ kind: 'flying', answer: null });
  await a.tick();
  assert.equal(f.sent.length, 1);
  assert.equal(status.at(-1) ?? '', '');
  state.now += 60_000;
  await a.tick();
  assert.equal(f.sent.length, 1, 'no second one in flight');
  for (const busy of [{ landing: true }, { lastFightAt: T }, { jumping: true }]) {
    const g = auto({ kind: 'flying', moment: busy });
    await g.a.tick();
    assert.deepEqual(g.f.pressed, []);
  }
  const held = auto({ kind: 'space' });
  held.f.held = true;
  await held.a.tick();
  assert.deepEqual(held.f.pressed, []);
});

test('auto: a first try in flight that was interrupted is not made again until standing', async () => {
  const { a, f, state } = auto({ kind: 'flying' });
  f.heldAfter = 2;
  await a.tick();
  f.heldAfter = null;
  const pressed = f.pressed.length;
  state.now += 60_000;
  await a.tick();
  assert.equal(f.pressed.length, pressed);
  state.kind = 'standing';
  await a.tick();
  assert.ok(f.pressed.length > pressed);
});

const good: MomentInput = { now: T, gameInFront: true, keyHeld: false, lastKeyAt: null, open: null, menu: false, down: false, lastFightAt: null, landing: false, jumping: false, capsLock: false, clipboardSafe: true };

test('moment: every bad moment is refused', () => {
  assert.equal(badMoment(good), null);
  const bad: Partial<MomentInput>[] = [{ gameInFront: false }, { keyHeld: true }, { lastKeyAt: T - 500 }, { open: 'chat' }, { menu: true }, { down: true }, { lastFightAt: T - 5000 }, { landing: true }, { jumping: true }, { capsLock: true }, { clipboardSafe: false }];
  for (const b of bad) assert.notEqual(badMoment({ ...good, ...b }), null, JSON.stringify(b));
});

test('moment: the chat, its hiding and open screens are followed by the keys pressed', () => {
  const w = new KeyWatch();
  w.press(VK.enter, T);
  assert.equal(w.open(T), 'chat');
  w.press(VK.enter, T + 1000);
  assert.equal(w.open(T + 1000), null);
  w.press(VK.f12, T);
  assert.equal(w.open(T + GUESS_MS - 1), 'hidden-chat');
  assert.equal(w.open(T + GUESS_MS), null, 'a guess does not last for ever');
  w.press(VK.f12, T);
  w.press(VK.f2, T);
  assert.equal(w.open(T), 'screen');
  w.press(VK.escape, T);
  assert.equal(w.open(T + 9000), 'screen', 'ten seconds after a menu key');
  assert.equal(w.open(T + 10_000), null);
});

/** A window of our own: records what arrives, and answers like the game would. */
function fake(opts: { answer?: string | null } = {}) {
  const f = {
    clip: 'my own note', seq: 1, front: true, held: false, pressed: [] as string[], chat: '', sent: [] as string[],
    heldAfter: null as number | null,
    keys: null as unknown as Keys,
  };
  let ctrl = false;
  let open = false;
  const copy = (t: string) => ((f.clip = t), f.seq++);
  f.keys = {
    send(scan, up) {
      f.pressed.push(`${scan}${up ? 'u' : 'd'}`);
      if (scan === SCAN.ctrl) ctrl = !up;
      if (!up && scan === SCAN.enter) {
        if (open) {
          f.sent.push(f.chat);
          if (f.chat === COMMAND && opts.answer !== null) copy(opts.answer ?? LINE);
          f.chat = '';
        }
        open = !open;
      }
      if (!up && scan === V && ctrl && open) f.chat += f.clip;
      return true;
    },
    pasteScan: () => V,
    gameInFront: () => f.front,
    anyHeld: () => f.held || (f.heldAfter !== null && f.pressed.length >= f.heldAfter),
    clipboardSeq: () => f.seq,
    writeClipboard: (t) => void copy(t),
    sleep: async () => undefined,
  };
  return { f, copy, isOpen: () => open };
}

test('typing: only the one command arrives, by paste', async () => {
  const { f } = fake();
  assert.equal(await sendShowLocation(f.keys), 'typed');
  assert.deepEqual(f.sent, ['/showlocation']);
  assert.deepEqual(f.pressed, ['28d', '28u', '29d', `${V}d`, `${V}u`, '29u', '28d', '28u']);
});

test('typing: nothing when the game is not in front or a key is held', async () => {
  for (const set of [{ front: false }, { held: true }]) {
    const { f } = fake();
    Object.assign(f, set);
    assert.equal(await sendShowLocation(f.keys), 'interrupted');
    assert.deepEqual(f.pressed, []);
  }
});

test('typing: interrupted, one Enter and nothing else; after the paste the command goes out', async () => {
  // Enter down, Enter up | Ctrl, V, V, Ctrl | Enter
  for (const [after, result, more] of [[0, 'interrupted', []], [2, 'interrupted', ['28d', '28u']], [6, 'typed', ['28d', '28u']]] as const) {
    const { f, isOpen } = fake();
    if (after) f.heldAfter = after;
    else f.held = true;
    assert.equal(await sendShowLocation(f.keys), result, String(after));
    assert.deepEqual(f.pressed.slice(after), more, String(after));
    assert.equal(isOpen(), false);
    assert.deepEqual(f.sent, after === 6 ? [COMMAND] : after ? [''] : []);
  }
});

test('typing: with another window in front nothing more is pressed', async () => {
  for (const after of [2, 6]) {
    const { f } = fake();
    Object.defineProperty(f, 'front', { get: () => f.pressed.length < after });
    assert.equal(await sendShowLocation(f.keys), 'away');
    assert.equal(f.pressed.length, after);
  }
});

test('typing: a refused paste closes the box too, and Ctrl comes up', async () => {
  const { f, isOpen } = fake();
  const send = f.keys.send;
  f.keys.send = (scan, up) => send(scan, up) && !(scan === V && !up);
  assert.equal(await sendShowLocation(f.keys), 'refused');
  assert.equal(isOpen(), false);
  assert.ok(f.pressed.includes('29u'));
});

test("typing: the player's own copy is never pasted into the chat", async () => {
  const { f, copy } = fake();
  f.keys.sleep = async () => void (f.pressed.length === 2 && f.clip === COMMAND && copy('secret'));
  assert.equal(await sendShowLocation(f.keys), 'interrupted');
  // an empty box, shut
  assert.deepEqual(f.sent, ['']);
});

function auto(opts: { answer?: string | null; on?: boolean; kind?: AskInput['situation']; fixAt?: number; moment?: Partial<ReturnType<AutoDeps['moment']>> } = {}) {
  const { f, copy, isOpen } = fake(opts);
  const got: number[] = [];
  const status: string[] = [];
  const lines: string[] = [];
  const state = { now: T, on: opts.on ?? true, kind: opts.kind ?? ('standing' as AskInput['situation']), down: new Set<number>(), fixAt: opts.fixAt ?? null, arrivedAt: null as number | null };
  const deps: AutoDeps = {
    keys: { ...f.keys, down: (vk) => state.down.has(vk), capsLock: () => false },
    now: () => state.now,
    on: () => state.on,
    gameRunning: () => true,
    situation: (now) => ({ gapS: 30, liveSince: T - 60_000, fixAt: state.fixAt, position: null, situation: state.kind, standingSince: now - 1000, arrivedAt: state.arrivedAt, inTown: false }),
    moment: () => ({ menu: false, down: false, lastFightAt: null, landing: false, jumping: false, ...opts.moment }),
    readClipboard: () => f.clip,
    saveClipboard: () => {
      const saved = f.clip;
      return { restore: () => void copy(saved) };
    },
    clipboardPrivate: () => false,
    clipboardEmpty: () => f.clip === '',
    take: (p) => got.push(p.x),
    ignoreClipboard: () => undefined,
    status: (t) => status.push(t),
    log: (l) => lines.push(l),
  };
  return { a: new AutoAsk(deps), f, got, status, lines, state, isOpen, deps };
}

test('auto: nothing has to be seen or answered first; asks, takes the reading, gives the copied text back', async () => {
  const { a, f, got } = auto();
  await a.tick();
  assert.deepEqual(got, [1000.5]);
  assert.equal(f.clip, 'my own note');
});

test('auto: switched off, it never asks, however good the moment', async () => {
  const { a, f, state } = auto({ on: false });
  for (let i = 0; i < 5; i++) {
    await a.tick();
    state.now += 60_000;
  }
  assert.deepEqual(f.pressed, []);
});

test('auto: until the game has answered once, only while standing still', async () => {
  const { a, f, state } = auto({ kind: 'space', fixAt: T - 200_000 });
  await a.tick();
  assert.deepEqual(f.pressed, []);
  state.kind = 'standing';
  await a.tick();
  assert.deepEqual(f.sent, ['/showlocation']);
});

test('auto: three tries without an answer, then it stops and says so', async () => {
  const { a, f, status, state } = auto({ answer: null });
  await a.tick();
  assert.deepEqual(status.at(-1) ?? '', '');
  assert.equal(f.clip, 'my own note');
  for (let i = 0; i < 4; i++) {
    state.now += 60_000;
    await a.tick();
  }
  assert.equal(status.at(-1), STOPPED_TEXT);
  assert.equal(f.sent.length, 3);
});

/** Stopped, then what the ship does next. */
async function stopped() {
  const g = auto({ answer: null, fixAt: T - 200_000 });
  for (let i = 0; i < 3; i++) {
    await g.a.tick();
    g.state.now += 60_000;
  }
  assert.equal(g.a.stopped, true);
  return g;
}

test('auto: stopped, it tries once again after the next landing', async () => {
  const g = await stopped();
  for (const kind of ['standing', 'flying'] as const) {
    g.state.kind = kind;
    await g.a.tick();
    g.state.now += 60_000;
  }
  assert.equal(g.f.sent.length, 3, 'standing where it stopped is no landing');
  g.state.kind = 'standing';
  await g.a.tick();
  assert.equal(g.f.sent.length, 4);
  assert.equal(g.a.stopped, true, 'one try, and without an answer it stops again');
});

test('auto: a map that may be open explains a missing answer; once more when it is shut', async () => {
  const g = auto({ answer: null });
  g.state.down.add(VK.f2);
  await g.a.tick();
  g.state.down.clear();
  // no sign of it shutting: waited for, ten seconds at the most
  for (const later of [5000, 9000]) {
    g.state.now = T + later;
    await g.a.tick();
  }
  assert.equal(g.f.sent.length, 0);
  g.state.now = T + 11_000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
  assert.equal(g.a.stopped, false);
  assert.ok(g.lines.some((l) => l.includes('menu or map may be open')));
  // still nothing to show it shut: held back, then once more
  g.state.now += 9000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
  // a flying key shows it
  g.state.down.add(VK.w);
  await g.a.tick();
  g.state.down.clear();
  g.state.now += 2000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 2);
  assert.equal(g.a.stopped, false, 'the explained one does not count');
});

test('auto: its key again, Escape or the game\'s menu shutting show a screen is gone', async () => {
  for (const sign of [VK.f2, VK.escape, VK.space]) {
    const w = new KeyWatch();
    w.press(VK.f2, T);
    w.press(sign, T + 1000);
    assert.equal(w.screenMaybeOpen, false, String(sign));
    assert.equal(w.open(T + 12_000), null, String(sign));
  }
});

test('auto: the one try in flight waits three seconds without a key', async () => {
  const g = auto({ kind: 'flying' });
  g.f.held = true;
  await g.a.tick();
  g.f.held = false;
  g.state.now += 2900;
  await g.a.tick();
  assert.equal(g.f.sent.length, 0);
  g.state.now += 200;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
});

test('auto: after F12 flying waits for a new proof; after Escape only a moment', async () => {
  for (const [key, sentAfter] of [[VK.escape, 2], [VK.f12, 1]]) {
    const { a, f, state } = auto();
    await a.tick();
    state.kind = 'flying';
    state.down.add(key);
    state.now += 60_000;
    await a.tick();
    state.down.clear();
    // F12 again: the chat shows, but nothing proves it
    if (key === VK.f12) (state.down.add(key), await a.tick(), state.down.clear());
    state.now += 60_000;
    await a.tick();
    assert.equal(f.sent.length, sentAfter, `key ${key}`);
  }
});

/** A jump, and then a ship that only drifts. `wait` says how many tries there have been since it arrived. */
async function jumped(g: ReturnType<typeof auto>, kind: 'space' | 'flying') {
  g.state.kind = 'quantum';
  g.state.now += 60_000;
  await g.a.tick();
  g.state.kind = kind;
  g.state.arrivedAt = g.state.now;
  const before = g.f.sent.length;
  return async (ms: number) => {
    g.state.now += ms;
    await g.a.tick();
    return g.f.sent.length - before;
  };
}
const tap = async (g: ReturnType<typeof auto>, vk: number) => {
  g.state.down.add(vk);
  await g.a.tick();
  g.state.down.clear();
  g.state.now += 1000;
  await g.a.tick();
};

test('auto: with a proven chat the map before a jump changes nothing: asked while the ship drifts', async () => {
  const g = auto();
  await g.a.tick();
  g.state.fixAt = g.state.now;
  g.state.kind = 'flying';
  g.state.now += 60_000;
  await tap(g, VK.f2);
  await tap(g, VK.f2);
  const wait = await jumped(g, 'flying');
  assert.equal(await wait(11_000), 1);
});

test('auto: unproven (F12 pressed, or the first try in flight brought nothing), an arrival still gets its try', async () => {
  for (const kind of ['space', 'flying'] as const) {
    // F12 hidden and shown again: nothing proves the chat since
    const f12 = auto();
    await f12.a.tick();
    f12.state.fixAt = f12.state.now;
    f12.state.kind = kind;
    await tap(f12, VK.f12);
    await tap(f12, VK.f12);
    assert.equal(await (await jumped(f12, kind))(4000), 1, `F12, ${kind}`);
    // never a reading: the one try after take-off went unanswered
    const none = auto({ answer: null, kind });
    await none.a.tick();
    assert.equal(none.f.sent.length, 1);
    assert.equal(await (await jumped(none, kind))(4000), 1, `no reading yet, ${kind}`);
  }
});

test('auto: the unproven try waits three seconds without a key and is one per arrival; two unanswered stop it', async () => {
  const g = auto({ answer: null, fixAt: T - 200_000 });
  g.state.kind = 'space';
  const wait = await jumped(g, 'space');
  g.f.held = true;
  assert.equal(await wait(0), 0);
  g.f.held = false;
  assert.equal(await wait(2900), 0);
  assert.equal(await wait(200), 1);
  for (let i = 0; i < 4; i++) assert.equal(await wait(60_000), 1);
  assert.equal(g.a.willAsk('space', g.state.fixAt, g.state.arrivedAt), false);
  g.state.arrivedAt = g.state.now;
  assert.equal(await wait(4000), 2);
  await wait(30_000);
  g.state.arrivedAt = g.state.now;
  assert.equal(await wait(4000), 3);
  assert.equal(g.a.stopped, true);
});

test('auto: a reading of the player’s own starts it again', async () => {
  const { a, f, state, status } = await stopped();
  a.playerRead();
  assert.equal(status.at(-1), '');
  state.now += 60_000;
  await a.tick();
  assert.equal(f.sent.length, 4);
});

test('auto: the own key does it once, also with the switch off', async () => {
  const { a, f, state } = auto({ on: false });
  a.askOnce();
  await a.tick();
  state.now += 60_000;
  await a.tick();
  assert.deepEqual(f.sent, ['/showlocation']);
});

test('auto: switched off, no key is read and no window looked at; the own key alone brings them back for its try', async () => {
  const { a, f, state, got } = auto({ on: false });
  const reads = { keys: 0, front: 0 };
  const down = state.down.has.bind(state.down);
  state.down.has = (vk) => (reads.keys++, down(vk));
  Object.defineProperty(f, 'held', { get: () => (reads.keys++, false) });
  Object.defineProperty(f, 'front', { get: () => (reads.front++, true) });
  await a.tick();
  await a.tick();
  assert.deepEqual([reads.keys, reads.front, got.length, f.pressed.length], [0, 0, 0, 0]);
  a.askOnce();
  await a.tick();
  assert.ok(reads.keys > 0);
  assert.equal(got.length, 1);
});

test('auto: the own key is an order: a guessed menu and a pause do not hold it back', async () => {
  const g = auto({});
  await g.a.tick();
  const before = g.f.sent.length;
  await tap(g, VK.f2);
  g.state.now += 500;
  g.a.askOnce('route key');
  await g.a.tick();
  assert.equal(g.f.sent.length, before + 1);
});

test('auto: keys held after the own key are waited for 1.5 s, then the order is dropped and said', async () => {
  const g = auto({ on: false });
  g.f.held = true;
  g.a.askOnce();
  await g.a.tick();
  g.state.now += ORDER_KEYS_MS;
  await g.a.tick();
  assert.equal(g.a.letGo, true);
  g.f.held = false;
  await g.a.tick();
  assert.deepEqual(g.f.sent, []);
});

test('auto: a key that types nothing, down for 20 s with nothing happening, no longer counts; a letter always does', async () => {
  for (const [vk, sent] of [[0x7c, 1], [0x57, 0]]) {
    const g = auto({});
    g.deps.keys.heldKeys = () => [vk];
    g.deps.keys.anyHeld = (except = []) => !except.includes(vk);
    await g.a.tick();
    g.state.now += STUCK_MS;
    await g.a.tick();
    g.state.now += 2000;
    await g.a.tick();
    assert.equal(g.got.length, sent, `key ${vk}`);
  }
});

test('due: just arrived or landed, or old and too far off; not a good or a recent one', () => {
  const i = { now: T, situation: 'flying', fixAt: T - DUE_AFTER_MS, arrivedAt: null, standingSince: null, position: { error: 3000, height: 0 } };
  assert.equal(isDue(i), true);
  assert.equal(isDue({ ...i, fixAt: T - 60_000 }), false);
  assert.equal(isDue({ ...i, position: { error: 100, height: 0 } }), false);
  assert.equal(isDue({ ...i, situation: 'standing', fixAt: T - 1000, standingSince: T - 500 }), true);
});

test('auto: a line they are typing holds back even their own key', async () => {
  const g = auto({});
  await g.a.tick();
  await tap(g, VK.enter);
  await tap(g, VK.w);
  const before = g.f.sent.length;
  g.a.askOnce();
  await g.a.tick();
  assert.equal(g.f.sent.length, before);
  g.state.now += 10_000;
  g.a.askOnce();
  await g.a.tick();
  assert.equal(g.f.sent.length, before + 1);
});

test('clipboard: a password marked private is never read, so no try is made with it', () => {
  assert.deepEqual([...PRIVATE_FORMATS], ['ExcludeClipboardContentFromMonitorProcessing', 'Clipboard Viewer Ignore']);
  assert.deepEqual([...ASKING_FORMATS], ['CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard']);
  let reads = 0;
  const marked = { clipboardPrivate: () => true, clipboardFormats: () => 2, clipboardTake: () => (reads++, []), clipboardPut: () => true };
  assert.equal(saveClipboard(marked), null);
  assert.equal(readOpenText({ readText: () => (reads++, 'hunter2') }, marked), '');
  assert.equal(reads, 0);
});

test('window in front: its program is asked for once per window and process, not every look', () => {
  const asked: number[] = [];
  const exe = namedOnce((pid) => (asked.push(pid), pid === 7 ? 'starcitizen.exe' : 'other.exe'));
  for (let i = 0; i < 100; i++) assert.equal(exe(1, 7), 'starcitizen.exe');
  exe(2, 8);
  assert.equal(exe(1, 7), 'starcitizen.exe');
  assert.deepEqual(asked, [7, 8]);
  exe(1, 9);
  assert.deepEqual(asked, [7, 8, 9], 'a new process behind the window');
});

test('auto: an open chat is left alone', async () => {
  const { a, f, state } = auto({ kind: 'space' });
  state.down.add(VK.enter);
  await a.tick();
  state.down.clear();
  state.kind = 'standing';
  state.now += 2000;
  await a.tick();
  assert.deepEqual(f.pressed, []);
});

const source: Source = {
  position: { system: 'stanton', bodyId: 'hurston', bodyName: 'Hurston', lat: 10.1234567, lon: -20, height: 1500.4, estimate: true, error: 120, fixAt: T, near: null },
  point: { x: 1, y: 2, z: 3 }, heading: 271.26, speed: 140.4, aboard: true,
};

function sender() {
  const sent: (Position | null)[] = [];
  let refuse: () => void = () => undefined;
  const s = new PositionSender((p, r) => (sent.push(p), (refuse = r), true));
  return { s, sent, refuse: () => refuse() };
}

test('log: a line per try and per stop, a waiting reason once, nothing of what was read or copied', async () => {
  const good = auto({ on: false });
  await good.a.tick();
  await good.a.tick();
  good.state.on = true;
  await good.a.tick();
  const said = good.lines.filter((l) => !l.startsWith('typed in'));
  assert.equal(said.length, 3);
  assert.deepEqual(said.slice(0, 2), ['waiting: switched off', 'asked (standing)']);
  assert.match(said[2], /^answered after \d+ ms$/);

  const silent = auto({ answer: null });
  for (let i = 0; i < 3; i++) {
    await silent.a.tick();
    silent.state.now += 60_000;
  }
  assert.deepEqual(silent.lines.filter((l) => !/^(last minute:|typed in|the chat is not)/.test(l)), ['asked (standing)', 'no answer', 'asked (standing)', 'no answer', 'asked (standing)', 'no answer three times, stopped']);
  assert.ok(![...good.lines, ...silent.lines].some((l) => /1000|-2000|my own note|Coordinates:/.test(l)));
});

test('upload: the position, at most once a second, again after 10 s, cleared when it ends', () => {
  const { s, sent } = sender();
  s.tick(source, true, T);
  assert.deepEqual(sent[0], { at: new Date(T).toISOString(), fixAt: new Date(T).toISOString(), estimate: true, system: 'stanton', body: 'hurston', lat: 10.123457, lon: -20, alt: 1500, heading: 271.3, speed: 140, error: 120, mode: 'ship' });
  s.tick(source, true, T + 500);
  s.tick(source, true, T + 5000);
  assert.equal(sent.length, 1);
  s.tick(source, true, T + 10_000);
  s.tick(null, true, T + 10_500);
  s.tick(null, true, T + 11_000);
  assert.equal(sent.length, 3);
  assert.equal(sent[2], null);
});

test('upload: nothing when not shared, cleared when sharing stops, quiet after a refusal', () => {
  const { s, sent, refuse } = sender();
  s.tick(source, false, T);
  assert.equal(sent.length, 0);
  s.tick(source, true, T);
  s.tick(source, false, T + 2000);
  assert.equal(sent.at(-1), null);
  s.tick(source, true, T + 3000);
  refuse();
  s.tick(source, true, T + 30_000);
  assert.equal(sent.length, 3);
  s.tick(source, true, T + 70_000);
  assert.equal(sent.length, 4);
});

test('upload: open space sends the point, not latitude', () => {
  const { s, sent } = sender();
  s.tick({ ...source, position: { ...source.position, bodyId: null }, heading: null }, true, T);
  assert.deepEqual(sent[0]!.space, { x: 1, y: 2, z: 3 });
  assert.ok(!('lat' in sent[0]!) && !('heading' in sent[0]!));
});

test('the two numbered marks: 0, too short and unreadable keep a copy out, 1 and no mark do not', () => {
  const zero = new Uint8Array([0, 0, 0, 0]), one = new Uint8Array([1, 0, 0, 0]);
  const cases: Array<[string, Array<Uint8Array | null>, boolean]> = [
    ['no mark', [], true],
    ['1', [one, one], true],
    ['0', [zero, zero], false],
    ['one of them 0', [one, zero], false],
    ['3 bytes', [new Uint8Array([1, 0, 0])], false],
    ['unreadable', [null], false],
  ];
  for (const [name, values, allowed] of cases) {
    assert.equal(values.every(noteAllows), allowed, name);
    let reads = 0;
    const win = { clipboardPrivate: () => !values.every(noteAllows), clipboardFormats: () => 3, clipboardTake: () => (reads++, []), clipboardPut: () => true };
    assert.equal(saveClipboard(win) !== null, allowed, name);
    assert.equal(reads > 0, allowed, `${name}: only read when allowed`);
  }
});

test('auto: without the game folder that is the reason said, not the telemetry', async () => {
  const g = auto();
  g.deps.situation = () => null;
  g.deps.noTelemetryWhy = () => NO_FOLDER;
  await g.a.tick();
  assert.match(g.a.view.reason, /folder not found/);
});

test('keys: typing in the chat opens nothing; an apostrophe there is not the console', () => {
  const w = new KeyWatch();
  w.press(VK.enter, T);
  for (const vk of [VK.grave, VK.f12, VK.i, VK.f2, VK.tab]) assert.equal(w.press(vk, T + 1000), false);
  w.press(VK.enter, T + 2000);
  assert.equal(w.open(T + 2000), null);
});

test('keys: coordinates arriving end every guess of a chat, console or screen', () => {
  const w = new KeyWatch();
  w.press(VK.f12, T);
  w.press(VK.grave, T);
  w.press(VK.f2, T);
  w.proven();
  assert.equal(w.open(T), null);
});

test('auto: the console key is taken where it is on the layout, not by its character', async () => {
  // UK: the key left of 1 is 0xDF, and 0xC0 is the apostrophe
  for (const [vk, waits] of [[VK.grave, false], [0xdf, true]] as const) {
    const g = auto({ kind: 'standing' });
    (g.deps.keys as any).consoleVk = () => 0xdf;
    g.a.playerRead();
    await tap(g, vk);
    g.state.now += 5000;
    await g.a.tick();
    assert.equal(g.f.sent.length, waits ? 0 : 1, String(vk));
  }
});

test('auto: a reading of the player’s own ends the guess of a hidden chat at once', async () => {
  const g = auto({ kind: 'flying', fixAt: T - 60_000 });
  g.a.playerRead();
  await tap(g, VK.f12);
  g.a.playerRead();
  g.state.now += 5000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
});

test('auto: a guess of a hidden chat ends by itself, and one careful try follows, also in flight', async () => {
  const g = auto({ kind: 'flying', fixAt: T - 60_000, answer: null });
  g.a.playerRead();
  await tap(g, VK.f12);
  g.state.now += 30_000;
  await g.a.tick();
  assert.equal(g.f.pressed.length, 0, 'still believed');
  g.state.now += GUESS_MS;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
  g.state.now += 60_000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1, 'one only');
  assert.equal(g.a.view.last?.result, 'no answer');
});

test('auto: a key held for long is said, never which one, and unsaid when let go', async () => {
  const g = auto({ kind: 'standing' });
  g.f.held = true;
  await g.a.tick();
  g.state.now += HELD_SAY_MS;
  await g.a.tick();
  assert.equal(g.status.at(-1), HELD_TEXT);
  assert.equal(g.a.view.reason, HELD_TEXT);
  g.f.held = false;
  g.state.now += 100;
  await g.a.tick();
  assert.notEqual(g.a.view.reason, HELD_TEXT);
});

test('auto: "Copy what happened" holds times and fixed words only, the last 60 lines', async () => {
  const g = auto({ kind: 'standing' });
  await g.a.tick();
  g.a.note('clipboard not taken: kind not known (Some Program Format)');
  const h = g.a.history;
  assert.ok(h.every((l) => /^\d\d:\d\d:\d\d /.test(l)) && h.some((l) => l.endsWith('asked (standing)')));
  assert.ok(h.at(-1)!.endsWith('clipboard not taken: kind not known'));
  assert.doesNotMatch(h.join('\n'), /1000\.5|my own note|Some Program/);
  for (let i = 0; i < 80; i++) g.a.note('x');
  assert.equal(g.a.history.length, 60);
});

/** A jump ends while the player flies with a proven chat: ms until the position, ticking every 50 ms. */
async function afterJump(opts: { asked?: number; heldMs?: number }) {
  const g = auto({ kind: 'flying', fixAt: T - 120_000 });
  g.a.playerRead();
  if (opts.asked !== undefined) {
    // a try just before the jump: its gap must not hold the arrival back
    g.state.now = T - opts.asked;
    await g.a.tick();
    g.state.now = T;
  }
  const before = g.f.sent.length;
  g.state.arrivedAt = T;
  g.state.fixAt = T - 120_000;
  for (let t = 0; t <= 40_000; t += 50) {
    g.state.now = T + t;
    g.f.held = t < (opts.heldMs ?? 0);
    await g.a.tick();
    if (g.f.sent.length > before) return { ms: t, lines: g.lines };
  }
  return { ms: Infinity, lines: g.lines };
}

test('auto: after a jump it asks at the first calm moment, also right after a try before the jump', async () => {
  assert.equal((await afterJump({})).ms, 0);
  assert.equal((await afterJump({ asked: 8000 })).ms, 0, 'the gap of 30 s does not apply');
  const held = await afterJump({ heldMs: 3000 });
  assert.equal(held.ms, 3950, '1 s after the last moment the key was down: it is due');
  assert.ok(held.lines.some((l) => l === 'position 3950 ms after the jump, waited for keys in use'), held.lines.join('|'));
});

test('auto: an answer with the place from before the jump is asked again shortly', async () => {
  const g = auto({ kind: 'space', fixAt: T - 120_000 });
  let takes = 0;
  g.deps.take = () => ++takes > 1;
  g.a.playerRead();
  g.state.arrivedAt = T;
  await g.a.tick();
  assert.ok(g.lines.includes('that was the place from before the jump: asking again'));
  g.state.now += 2500;
  await g.a.tick();
  assert.equal(takes, 2);
});

test('auto: once answered it never stops for good: 60 s, 2 min, then every 5 min, until an answer', async () => {
  const g = auto({ kind: 'flying', fixAt: T - 120_000, answer: null });
  g.a.playerRead();
  const run = async (ms: number) => {
    const before = g.f.sent.length;
    for (let t = 0; t < ms; t += 1000) {
      g.state.now += 1000;
      await g.a.tick();
    }
    return g.f.sent.length - before;
  };
  await g.a.tick();
  // in flight a minute apart at the least
  await run(65_000);
  assert.equal(g.f.sent.length, 3);
  assert.equal(g.a.stopped, false);
  assert.equal(g.a.unanswered, true, 'the way by hand is offered meanwhile');
  for (const gap of [60, 120, 300, 300]) assert.ok(g.lines.length && (await run(gap * 1000 + 5000)) === 1, `one try after ${gap} s: ${g.lines.join('|')}`);
  assert.ok(g.lines.includes('no answer again: next try in 300 s'));
  assert.ok(g.lines.some((l) => /^last minute: tries \d+, answered 0, not sent 0, broken by the player 0, waited: .*no answer lately \d+ s/.test(l)), g.lines.join('|'));
  // an arrival does not wait its turn
  g.state.now += 1000;
  g.state.arrivedAt = g.state.now;
  await g.a.tick();
  assert.equal(g.a.view.last?.result, 'no answer');
  assert.equal(g.a.view.last?.at, g.state.now);
});

type What = 'letter' | 'enter' | 'escape' | 'mouse' | 'stick' | 'steering' | 'copy' | 'window';

/**
 * A try on a clock of its own against a game with a chat box and a menu: `at` ms after the first key something happens
 * for 12 ms. The player's letter lands in an open box, their Enter opens or sends, their Escape leaves the box or, with
 * none open, brings up the menu (that one is theirs).
 */
async function disturbed(at: number, what: What) {
  let now = 0, done = false, open = false, box = '', clip = 'my note', seq = 1, ctrl = false;
  const posted: string[] = [], pressed: string[] = [], why: string[] = [];
  const enter = () => {
    if (open && box) posted.push(box);
    open = !open;
    box = '';
  };
  const on = () => now >= at && now < at + 12;
  const happen = () => {
    if (done || now < at) return;
    done = true;
    if (what === 'letter' && open) box += 'w';
    if (what === 'enter') enter();
    if (what === 'escape') (open = false), (box = '');
    if (what === 'copy') (clip = 'their words'), seq++;
  };
  const vk = what === 'enter' ? 0x0d : what === 'escape' ? 0x1b : what === 'letter' ? 0x57 : null;
  const keys: Keys = {
    send(scan, up) {
      happen();
      pressed.push(`${scan}${up ? 'u' : 'd'}`);
      if (scan === SCAN.ctrl) ctrl = !up;
      if (!up && scan === SCAN.enter) enter();
      if (!up && scan === V && ctrl && open) box += clip;
      return true;
    },
    pasteScan: () => V,
    gameInFront: () => !(what === 'window' && on()),
    anyHeld: (except = []) => on() && ((vk !== null && !except.includes(vk)) || what === 'mouse'),
    down: (key) => on() && key === vk,
    mouseHeld: () => what === 'mouse' && on(),
    sticks: () => what === 'stick' && on(),
    moved: () => what === 'steering' && now >= at,
    clipboardSeq: () => seq,
    writeClipboard: (t) => void ((clip = t), seq++),
    now: () => now,
    sleep: async (ms) => void ((now += ms), happen()),
  };
  const result = await sendShowLocation(keys, (w) => why.push(w));
  return { result, posted, pressed, open, why, clip };
}

test('typing: every disturbance at every 10 ms: only Enter and Ctrl+V, no box left open, nothing of theirs sent', async () => {
  const open: string[] = [], junk = new Set<string>();
  for (const what of ['letter', 'enter', 'escape', 'mouse', 'stick', 'steering', 'copy', 'window'] as const) {
    for (let at = 0; at <= 400; at += 10) {
      const r = await disturbed(at, what);
      const label = `${what} at ${at}: ${r.result}, ${r.pressed.join(' ')}, posted ${JSON.stringify(r.posted)}`;
      assert.ok(r.pressed.every((p) => [`${SCAN.enter}`, `${SCAN.ctrl}`, `${V}`].includes(p.slice(0, -1))), label);
      // every key that went down came up
      for (const scan of [SCAN.enter, SCAN.ctrl, V]) assert.equal(r.pressed.filter((p) => p === `${scan}d`).length, r.pressed.filter((p) => p === `${scan}u`).length, label);
      assert.ok(!r.posted.includes('their words'), label);
      // our own Enter down is theirs too, as Windows names it: then theirs cannot be told apart
      const hidden = what === 'enter' && r.why.length === 0;
      if (what === 'window' || hidden) continue;
      if (r.open) open.push(`${what} ${at}`);
      for (const text of r.posted) if (text !== COMMAND) junk.add(`${what} ${JSON.stringify(text)}`);
      if (r.result === 'typed' && !['enter', 'escape', 'letter'].includes(what)) assert.ok(r.posted.includes(COMMAND), label);
    }
  }
  // a copy in the 30 ms the paste key is down: the box may hold their text, so it is left for them
  assert.ok(open.every((o) => /^copy (2[3-6]0)$/.test(o)), open.join(', '));
  // a letter typed into the open box goes out with the Enter that shuts it
  assert.deepEqual([...junk].sort(), ['letter "/showlocationw"', 'letter "w"']);
});

test('typing: another window at any wait ends it with nothing more pressed', async () => {
  for (const at of [60, 280]) {
    const { f } = fake();
    let now = 0;
    const keys: Keys = { ...f.keys, now: () => now, sleep: async (ms) => void (now += ms), gameInFront: () => now < at };
    assert.equal(await sendShowLocation(keys), 'away');
    assert.equal(f.pressed.filter((p) => p === `${SCAN.enter}d`).length, 1);
  }
});

test('typing: the whole try is under 400 ms of waits', async () => {
  const { f } = fake();
  let now = 0;
  assert.equal(await sendShowLocation({ ...f.keys, now: () => now, sleep: async (ms) => void (now += ms) }), 'typed');
  assert.ok(now <= 400, String(now));
});

test('auto: Tab in a ship\'s seat is no map; on foot it is', async () => {
  for (const [seated, sends] of [[true, 1], [false, 0]] as const) {
    const g = auto({ kind: 'standing', moment: { seated } });
    await tap(g, VK.tab);
    await g.a.tick();
    assert.equal(g.f.sent.length, sends, String(seated));
  }
});


test('auto: after a try without an answer, typing within 10 s holds the next one back', async () => {
  const g = auto({ kind: 'space', fixAt: T - 120_000, answer: null });
  g.a.playerRead();
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
  assert.ok(g.lines.includes('the chat is not proven for 10 s'));
  // an arrival would be asked about at once
  g.state.now += 1000;
  g.state.arrivedAt = g.state.now;
  g.f.held = true;
  await g.a.tick();
  g.f.held = false;
  g.state.now += 5000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
  assert.ok(g.lines.includes('waiting: the chat may be open'), g.lines.join('|'));
  g.state.now += 5000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 2);
});

test('log: the minute line counts the gaps between keys', async () => {
  const g = auto({ on: true, kind: 'standing' });
  for (const gap of [100, 300, 500, 700, 2000]) {
    g.f.held = true;
    await g.a.tick();
    g.f.held = false;
    await g.a.tick();
    g.state.now += gap;
  }
  g.f.held = true;
  for (let i = 0; i < 65; i++) {
    g.state.now += 1000;
    await g.a.tick();
  }
  assert.ok(g.lines.some((l) => l.endsWith('gaps of 250/400/600/1500 ms: 4/3/2/1')), g.lines.join('|'));
});

test('auto: while the position is read another way nothing is typed, and typing goes on where it was', async () => {
  const { a, f, state, deps } = auto({ kind: 'space' });
  let elsewhere = false;
  deps.elsewhere = () => elsewhere;
  state.kind = 'standing';
  await a.tick();
  assert.equal(f.sent.length, 1);
  elsewhere = true;
  state.kind = 'space';
  a.askOnce();
  for (let i = 0; i < 5; i++) {
    await a.tick();
    state.now += 60_000;
  }
  assert.equal(f.sent.length, 1, "not on its own and not by the player's key");
  assert.equal(a.willAsk('space', null), false);
  elsewhere = false;
  assert.equal(a.willAsk('space', state.now - 200_000), true, 'the chat is still known to work: in flight too');
});

test('keys: flying or walking ends a guessed menu or map at once', () => {
  const w = new KeyWatch();
  for (const vk of [VK.f2, VK.escape]) {
    w.press(vk, T);
    w.flying();
    assert.equal(w.open(T + 1), null, String(vk));
  }
});

test('keys: the camera mode lasts as long as its key and a second; a console ten seconds', () => {
  const w = new KeyWatch();
  w.press(VK.f4, T);
  w.cameraHeld(T + 5000);
  assert.equal(w.open(T + 5999), 'camera');
  assert.equal(w.open(T + 6000), null);
  w.press(VK.grave, T);
  assert.equal(w.open(T + 9999), 'console');
  assert.equal(w.open(T + 10_000), null);
});

test('auto: Tab and I in a ship\'s seat open nothing', async () => {
  for (const vk of [VK.tab, VK.i]) {
    const g = auto({ kind: 'standing', moment: { seated: true } });
    await tap(g, vk);
    await g.a.tick();
    assert.equal(g.f.sent.length, 1, String(vk));
  }
});

test('town: a station or city with an armistice zone, not an outpost that has one', () => {
  const where = (...ids: string[]) => ({ armistice: true, path: ids.map((id) => ({ id, name: id })) });
  assert.equal(inTown(where('Stanton', 'Hurston', 'Lorville')), true);
  assert.equal(inTown(where('Stanton', 'Port Tressler')), true);
  assert.equal(inTown(where('Nyx', 'Delamar', 'Levski')), true);
  assert.equal(inTown(where('Nyx', 'Nyx I')), false);
  assert.equal(inTown(where('Nyx', 'Nyx I', 'test_outpost_001')), false);
  assert.equal(inTown({ ...where('Stanton', 'Lorville'), armistice: false }), false);
  assert.equal(inTown(null), false);
});

test('auto: after a jump or with no position a flying ship is not held to a minute, also while a route waits', async () => {
  for (const after of [{ arrivedAt: T + 25_000, position: null }, { position: null }]) {
    const g = auto({ kind: 'flying', fixAt: T - 120_000 });
    g.a.playerRead();
    await g.a.tick();
    assert.equal(g.f.sent.length, 1);
    g.state.now += 40_000;
    g.deps.routeSince = () => T + 30_000;
    const was = g.deps.situation;
    g.deps.situation = (now) => ({ ...was(now)!, fixAt: T + 1000, ...after });
    await g.a.tick();
    assert.equal(g.f.sent.length, 2, `${JSON.stringify(after)} ${g.lines.join('|')}`);
  }
});

test('auto: after a try without an answer the next one comes 10 s later, and the route box can tell', async () => {
  const g = auto({ kind: 'standing', answer: null });
  await g.a.tick();
  assert.equal(g.a.silent, true);
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 500) {
      g.state.now += 500;
      await g.a.tick();
    }
  };
  const asked = g.state.now;
  while (g.f.sent.length < 2 && g.state.now < asked + 30_000) await run(500);
  assert.ok(g.state.now - asked >= 10_000 && g.state.now - asked <= 12_000, `${g.state.now - asked}`);
});

/** A ship just out of a jump, slowing 6 m/s every second on one course; `kick(at)` = it turns that long. */
function arrived() {
  const g = auto({ kind: 'flying', fixAt: T - 120_000 });
  g.a.playerRead();
  g.state.arrivedAt = T;
  const turn = { on: false };
  g.deps.moment = () => ({ menu: false, down: false, lastFightAt: null, landing: false, jumping: false, ship: { heading: turn.on ? 90 : 10, speed: 400 - (6 * (g.state.now - T)) / 1000, climb: 0, radar: null, gear: '', landed: false } });
  /** Ticks every 100 ms; returns when a try began, ms after the jump. */
  const run = async (ms: number, during?: (t: number) => void) => {
    const began: number[] = [];
    for (let t = 0; t < ms; t += 100) {
      g.state.now += 100;
      during?.(g.state.now - T);
      const before = g.lines.length;
      const at = g.state.now - T;
      await g.a.tick();
      if (g.lines.slice(before).some((l) => l.startsWith('asked'))) began.push(at);
    }
    return began;
  };
  return { g, turn, run };
}

test('auto: just out of a jump an even slowing is calm', async () => {
  const { g, run } = arrived();
  const began = await run(5000);
  assert.equal(began.length, 1, g.lines.join('|'));
  assert.ok(began[0] <= 1500, `${began[0]}`);
});

test('auto: just out of a jump a try the ship breaks off is made again after 3 s of calm, twice at most, then the rest', async () => {
  const { g, turn, run } = arrived();
  const send = g.deps.keys.send;
  // every time the chat opens, the ship turns
  g.deps.keys.send = (scan, up) => {
    turn.on = true;
    return send(scan, up);
  };
  const began = await run(25_000, () => (turn.on = false));
  assert.equal(began.length, 3, `${began} ${g.lines.join('|')}`);
  for (const gap of [began[1] - began[0], began[2] - began[1]]) assert.ok(gap >= 3000 && gap <= 5000, `${gap}`);
});

test('auto: a due position that keys hold back for a minute is said; a long held letter is followed into another window', async () => {
  const g = auto({});
  let front = true, down = true;
  g.deps.keys.gameInFront = () => front;
  g.deps.keys.heldKeys = () => (down ? [0x57] : []);
  g.deps.keys.anyHeld = () => down;
  const run = async (seconds: number) => {
    for (let n = 0; n < seconds * 2; n++) {
      g.state.now += 500;
      await g.a.tick();
    }
  };
  await run(40);
  assert.equal(g.a.keysOverdue, false, 'not yet a minute');
  await run(30);
  assert.equal(g.a.keysOverdue, true);
  front = down = false;
  await run(5);
  front = down = true;
  await run(1);
  assert.ok(g.lines.includes('held letter: up while the game was away yes, down again on return yes'), g.lines.join('\n'));
  down = false;
  await run(10);
  assert.equal(g.got.length > 0, true);
  g.state.fixAt = g.state.now;
  await run(1);
  assert.equal(g.a.keysOverdue, false, 'gone with the position');
});

test('test build: nothing is typed while the installed app or the earlier test app runs', async () => {
  assert.equal(otherTypist('"explorer.exe","4","x"\r\n"VOIDLOG.GG.exe","12","Console"'), OTHER_APP);
  assert.equal(otherTypist('"VOIDLOG.GG Test.exe","12","Console"'), OTHER_APP);
  assert.equal(otherTypist('"VOIDLOG.GG Test 050.exe","12","Console"'), OTHER_APP);
  assert.equal(otherTypist('"VOIDLOG.GG Test 051.exe","12","Console"'), null);
  const g = auto({ kind: 'standing' });
  let other: string | null = OTHER_APP;
  g.deps.otherApp = () => other;
  await g.a.tick();
  assert.equal(g.f.pressed.length, 0);
  assert.match(g.a.view.reason, /other VOIDLOG/);
  other = null;
  g.state.now += 1000;
  await g.a.tick();
  assert.equal(g.f.sent.length, 1);
});
