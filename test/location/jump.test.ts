/**
 * The exact position after a quantum jump: the app's log of one arrival replayed step by step (no real coordinates),
 * then each of the things it showed on its own.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AutoAsk, BLOCKED_SAY_MS, BLOCKED_TEXT, RETRIES, type AutoDeps } from '../../electron/modules/location/auto-ask';
import { clipboardEmpty, clipboardPart, AFTER_FAILED_READ_MS, LOOK_AGAIN_MS, readOpenText, saveClipboard, type Board, type Marks } from '../../electron/modules/location/clipboard-guard';
import { LocationService } from '../../electron/modules/location/location-service';
import { SituationWatch } from '../../electron/modules/location/situation';
import { SCAN, COMMAND } from '../../electron/modules/location/typer';
import { carryOn, livePosition, startCarry, type Motion } from '../../shared/location/carry';
import { bodyById, pointOf } from '../../shared/location/geo';
import { badMoment, ARRIVAL_QUIET_MS, QUIET_MS, VK, type MomentInput } from '../../shared/location/moment';
import { needAsk } from '../../shared/location/ask';
import { RouteRun, type Route, type RouteInput } from '../../shared/location/route';
import { boxState } from '../../shared/location/route-words';

const nyx = bodyById('nyx-i')!;
/** 15:45:00 of the day of the log. */
const T = Date.UTC(2026, 11, 27, 15, 45, 0);
const at = (min: number, s: number) => T + (min - 45) * 60_000 + s * 1000;
const line = (height: number, when: number, lat = 10) => {
  const p = pointOf(nyx, { lat, lon: 20, height }, when);
  return `Coordinates: x:${p.x} y:${p.y} z:${p.z}`;
};
const flight: Motion = { aboard: true, heading: 90, speed: 0, climb: 0, altitude: null, landed: false, quantum: false };

type Content = { text?: string; html?: string; image?: number; files?: boolean; private?: boolean };
/** A clipboard of our own, seen the two ways the app sees one. */
function clipboard(start: Content) {
  const c = { now: start, seq: 1 };
  const set = (v: Content) => ((c.now = v), c.seq++);
  const formats = () => [...(c.now.text !== undefined ? ['text/plain'] : []), ...(c.now.html !== undefined ? ['text/html'] : []), ...(c.now.image !== undefined ? ['image/png'] : []), ...(c.now.files ? ['text/uri-list'] : [])];
  const board: Board = { availableFormats: formats, readText: () => c.now.text ?? '' };
  const marks: Marks = {
    clipboardPrivate: () => !!c.now.private,
    clipboardFormats: () => formats().length,
    clipboardTake: () => (c.now.files ? { why: 'kind not known (#15)', read: true } : formats().length ? [{ format: 1, data: Buffer.from(JSON.stringify(c.now)) }] : []),
    clipboardPut: (entries) => (set(entries.length ? (JSON.parse(Buffer.from(entries[0].data).toString()) as Content) : {}), true),
    clipboardSeq: () => c.seq,
  };
  return { c, set, board, marks };
}

/** The app around AutoAsk as location-manager puts it together, with the game and the clipboard stood in for. */
function app(start: Content = { text: 'my note' }) {
  const clip = clipboard(start);
  const o = {
    now: at(45, 0), motion: { ...flight } as Motion, front: true, held: false, down: new Set<number>(), sent: 0,
    /** What the game does with the clipboard after a try, by ms after it got the command. */
    game: [] as { ms: number; put(): Content }[],
    due: [] as { at: number; put(): Content }[],
    /** Since when a route has been waiting for a reading. */
    routeSince: null as number | null,
  };
  const lines: string[] = [], status: string[] = [];
  const run = () => {
    for (const e of o.due.filter((e) => e.at <= o.now)) clip.set(e.put());
    o.due = o.due.filter((e) => e.at > o.now);
  };
  const service = new LocationService({
    readClipboard: () => readOpenText(clip.board, clip.marks), clipboardSeq: () => clip.c.seq, enabled: () => true,
    gameRunning: () => true, streaming: () => true, motion: () => o.motion, system: () => 'nyx', now: () => o.now,
    onRead: () => auto.playerRead(),
  });
  const watch = new SituationWatch();
  let chat = false;
  const situation = (now: number) => service.liveSince === null ? null : watch.next(o.motion, service.carried, { gapS: 30, liveSince: service.liveSince, inTown: false }, now);
  const deps: AutoDeps = {
    keys: {
      send(scan, up) {
        if (!up && scan === SCAN.escape) chat = false;
        if (!up && scan === SCAN.enter) {
          chat = !chat;
          if (!chat) {
            o.sent++;
            o.due = o.game.map((g) => ({ at: o.now + g.ms, put: g.put }));
          }
        }
        return true;
      },
      pasteScan: () => 0x2f, gameInFront: () => o.front, anyHeld: () => o.held, capsLock: () => false,
      down: (vk) => o.down.has(vk), clipboardSeq: () => clip.c.seq, writeClipboard: (text) => void clip.set({ text }),
      sleep: async (ms) => { o.now += ms; run(); },
    },
    now: () => o.now,
    on: () => true,
    gameRunning: () => true,
    situation,
    moment: () => ({ menu: false, down: false, lastFightAt: null, landing: false, jumping: o.motion.quantum }),
    readClipboard: () => readOpenText(clip.board, clip.marks),
    saveClipboard: () => saveClipboard(clip.marks),
    routeSince: () => o.routeSince,
    clipboardPrivate: () => clip.marks.clipboardPrivate(),
    clipboardEmpty: () => clipboardEmpty(clip.board, clip.marks),
    take: (p, when) => service.take(p, when),
    ignoreClipboard: () => service.ignoreClipboard(),
    status: (t) => status.push(t),
    log: (l) => lines.push(l),
  };
  const auto = new AutoAsk(deps);
  let polled = 0;
  const step = async () => {
    o.now += 50;
    run();
    if (o.now - polled >= 250) (polled = o.now), service.tick();
    situation(o.now);
    await auto.tick();
  };
  const until = async (when: number) => { while (o.now < when) await step(); };
  /** The game answers: it empties the clipboard first and writes a moment later. */
  const answers = (height: number, emptyFor = 700, lat = 10) => {
    o.game = [{ ms: 50, put: () => ({}) }, { ms: emptyFor, put: () => ({ text: line(height, o.now, lat) }) }];
  };
  return { o, clip, service, auto, lines, status, step, until, answers };
}

const route: Route = {
  v: 1, id: 'r', rev: 1, target: { kind: 'place', name: 'Somewhere', system: 'nyx', body: 'nyx-i', lat: 0, lon: 0 },
  steps: [{ kind: 'descend', say: 'Fly down to Nyx I', to: { name: 'Nyx I', system: 'nyx', body: 'nyx-i', lat: 0, lon: 0 } }],
} as Route;

test('the log of the arrival, replayed: no position lost, the answer kept, the note and the screenshot given back', async () => {
  const g = app();
  const way = new RouteRun(route, at(45, 0));
  const box = () => {
    const p = g.service.position(), c = g.service.carried;
    const i: RouteInput = {
      now: g.o.now, telemetry: true, system: 'nyx', path: [], jump: { phase: g.o.motion.quantum ? 'travelling' : 'idle', distance: null, eta: null, spool: 0 },
      me: p && c ? { system: p.system, bodyId: p.bodyId, lat: p.lat, lon: p.lon, height: p.height, point: c.point, error: p.error, estimate: p.estimate, fixAt: p.fixAt } : null,
      speed: g.o.motion.speed, fetching: p === null,
    };
    way.advance(i);
    return boxState(way.view(i), 90, '').title;
  };

  // 15:45:17 asked in space, answered: the chat works
  g.o.motion = { ...flight, speed: 0 };
  g.o.game = [{ ms: 100, put: () => ({ text: line(1_500_000, g.o.now) }) }];
  await g.until(at(45, 30));
  assert.ok(g.lines.some((l) => l.startsWith('answered')), g.lines.join(' | '));
  // the jump
  g.o.motion = { ...flight, quantum: true };
  await g.until(at(47, 20));
  // 15:47:21 standing still after it, the clipboard emptied by the game and written a second later
  g.o.motion = { ...flight };
  g.answers(300_000, 1000);
  g.lines.length = 0;
  await g.until(at(47, 25));
  assert.match(g.lines.join(' | '), /asked \(standing\) \| typed in \d+ ms \| answered after \d+ ms/);
  assert.equal(g.clip.c.now.text, 'my note', "the player's own text is back");
  // down towards the planet at 800 m/s: the position stays, well past the 5 s after which it was called lost
  for (let s = 26; s <= 60; s++) {
    g.o.motion = { ...flight, speed: 800, climb: -500, altitude: 300_000 - (s - 25) * 500 };
    await g.until(at(47, s));
    assert.notEqual(box(), 'Position lost', `15:47:${s}`);
    assert.ok(g.service.position(), `15:47:${s}`);
  }
  // 15:48 a screenshot, taken while flying
  g.clip.set({ image: 7 });
  g.answers(100_000);
  g.o.motion = { ...flight, speed: 1200, climb: -100, altitude: 100_000 };
  g.lines.length = 0;
  await g.until(at(48, 40));
  assert.match(g.lines.join(' | '), /asked \(flying\) \| typed in \d+ ms \| answered/);
  assert.equal(g.clip.c.now.image, 7, 'the screenshot is back');
  assert.ok(g.service.position());
});

test('1: an emptied clipboard is waited out; private content and other text end the try and stay', async () => {
  for (const [other, kept] of [[{ text: 'typed by me' }, 'typed by me'], [{ text: 'secret', private: true }, 'secret']] as const) {
    const g = app();
    g.o.motion = { ...flight };
    g.o.game = [{ ms: 100, put: () => other }];
    await g.until(at(45, 30));
    assert.match(g.lines.join(' | '), /try dropped: something else was copied/);
    assert.equal(g.clip.c.now.text, kept);
  }
  // emptied and never written: the player's text comes back anyway
  const g = app();
  g.o.motion = { ...flight };
  g.o.game = [{ ms: 100, put: () => ({}) }];
  await g.until(at(45, 40));
  assert.match(g.lines.join(' | '), /no answer/);
  assert.equal(g.clip.c.now.text, 'my note');
  // a picture or files copied meanwhile are not written over
  const h = app();
  h.o.game = [{ ms: 100, put: () => ({ image: 3 }) }];
  await h.until(at(45, 40));
  assert.equal(h.clip.c.now.image, 3);
});

test('2: a reading high above a planet stays, the tail of its jump does not end it, a new jump does', () => {
  const high = () => startCarry(pointOf(nyx, { lat: 10, lon: 20, height: 400_000 }, T), T, 'nyx');
  let c = carryOn(high(), { ...flight, altitude: 400_000 }, T + 250);
  assert.equal(c.ended, null);
  assert.ok(livePosition(c, T + 250));
  // a ship's estimate stays with its ±, up to what the server takes
  c = carryOn({ ...c, error: 60_000 }, { ...flight, speed: 100, altitude: 1000 }, T + 500);
  assert.equal(c.ended, null);
  assert.equal(carryOn({ ...c, error: 1_001_000 }, { ...flight, altitude: 1000 }, T + 750).ended, 'loose');
  let tail = carryOn(high(), { ...flight, quantum: true }, T + 250);
  tail = carryOn(tail, { ...flight, speed: 20_000 }, T + 3000);
  assert.equal(tail.ended, null);
  tail = carryOn(tail, flight, T + 3250);
  assert.equal(carryOn(tail, { ...flight, quantum: true }, T + 4000).ended, 'quantum');
  // still "jumping" long after: it was not a tail
  assert.equal(carryOn(high(), { ...flight, quantum: true }, T + 11_000).ended, 'quantum');
});

test('2: a position a jump ended is asked for as after an arrival, in open space too', () => {
  const watch = new SituationWatch();
  const carry = { ...startCarry(pointOf(nyx, { lat: 0, lon: 0, height: 0 }, T), T, 'nyx'), ended: 'quantum' as const };
  const s = watch.next({ ...flight, heading: null, speed: 500 }, carry, { gapS: 30, liveSince: T - 60_000, inTown: false }, T + 40_000);
  assert.equal(s.arrivedAt, T + 40_000);
});

test('3: what was there is given back; files and private content mean no typing', () => {
  const p = clipboard({ image: 5, text: 'with a caption' });
  const saved = saveClipboard(p.marks)!;
  p.set({ text: '/showlocation' });
  assert.equal(saved.restore(), true);
  assert.deepEqual(p.c.now, { image: 5, text: 'with a caption' });
  let looked = 0;
  const q = clipboard({ files: true });
  const counting = { ...q.marks, clipboardTake: () => (looked++, q.marks.clipboardTake()) };
  const said: string[] = [];
  const log = (l: string) => said.push(l);
  assert.equal(saveClipboard(counting, log, 0), null);
  assert.equal(saveClipboard(counting, log, LOOK_AGAIN_MS - 1), null);
  assert.equal(looked, 1, 'a refused copy is not looked through again');
  assert.equal(saveClipboard(counting, log, LOOK_AGAIN_MS), null);
  assert.equal(looked, 2, 'but a few seconds later');
  assert.deepEqual(said, ['clipboard not taken: kind not known (#15)'], 'said once for the copy');
  // a read that came back empty is no verdict on the copy: a second later, and then it is there
  let reads = 0;
  const slow = { ...q.marks, clipboardTake: () => (++reads < 3 ? { why: 'empty read (#8)', read: false } : []) };
  assert.equal(saveClipboard(slow, log, 0), null);
  assert.equal(saveClipboard(slow, log, AFTER_FAILED_READ_MS - 1), null);
  assert.equal(reads, 1);
  assert.equal(saveClipboard(slow, log, AFTER_FAILED_READ_MS), null);
  assert.ok(saveClipboard(slow, log, 2 * AFTER_FAILED_READ_MS));
  assert.deepEqual(said.slice(1), ['clipboard not taken: empty read (#8)']);
  const secret: string[] = [];
  const marked = clipboard({ text: 'x', private: true }).marks;
  saveClipboard(marked, (l) => secret.push(l));
  saveClipboard(marked, (l) => secret.push(l));
  assert.deepEqual(secret, ['clipboard not taken: marked private']);
  const busy = clipboard({ text: 'x' });
  assert.equal(saveClipboard({ ...busy.marks, clipboardTake: () => null, clipboardSeq: () => 91 }), null);
  assert.ok(saveClipboard({ ...busy.marks, clipboardSeq: () => 91 }), 'a busy clipboard is tried again');
  assert.equal(saveClipboard(clipboard({ image: 5, private: true }).marks), null);
});

test('which kinds are copied as bytes, which Windows makes again, and which stop it', () => {
  const part = (f: number, name = '') => clipboardPart(f, name);
  for (const f of [1, 7, 8, 13, 16, 17]) assert.equal(part(f), 'copy', `#${f}`);
  for (const n of ['PNG', 'HTML Format', 'Rich Text Format', 'CanIncludeInClipboardHistory', 'SomethingOfItsOwn']) assert.equal(part(0xc100, n), 'copy', n);
  assert.deepEqual([part(2), part(9), part(0xc001, 'DataObject'), part(0xc002, 'Ole Private Data')], ['skip', 'skip', 'skip', 'skip']);
  for (const f of [3, 14, 15, 0x80, 0x300]) assert.equal(part(f), 'refuse', `#${f}`);
  for (const n of ['FileNameW', 'FileGroupDescriptorW', 'Shell IDList Array', 'Embed Source', 'Object Descriptor', 'Link Source']) assert.equal(part(0xc100, n), 'refuse', n);
});

const good: MomentInput = { now: T, gameInFront: true, keyHeld: false, lastKeyAt: T - 500, open: null, menu: false, down: false, lastFightAt: null, landing: false, jumping: false, capsLock: false, clipboardSafe: true };

/** Just arrived, flying, hands moving: a key every `every` ms. */
async function busyHands(every: number, sinceArrival: number) {
  const g = app();
  g.o.motion = { ...flight };
  g.answers(200_000);
  await g.until(at(45, 30));
  g.o.motion = { ...flight, quantum: true };
  await g.until(at(46, 30));
  g.o.motion = { ...flight, speed: 200 };
  g.o.held = true;
  await g.until(at(46, 30) + sinceArrival);
  g.lines.length = 0;
  const end = g.o.now + 6000;
  while (g.o.now < end) {
    g.o.held = g.o.now % every < 100;
    await g.step();
  }
  return g;
}

test('4: the first minute after a jump asks in a shorter pause, never while a key is held', async () => {
  assert.equal(badMoment(good), 'keys just used');
  assert.equal(badMoment({ ...good, quietMs: ARRIVAL_QUIET_MS }), null);
  assert.equal(badMoment({ ...good, quietMs: ARRIVAL_QUIET_MS, keyHeld: true }), 'key held');
  assert.ok(ARRIVAL_QUIET_MS < 1000 && QUIET_MS === 1500);
  assert.ok((await busyHands(1000, 1000)).lines.some((l) => l.startsWith('asked')));
  assert.ok((await busyHands(1000, 70_000)).lines.some((l) => l.startsWith('asked')), 'a minute later the position is still lost: as urgent');
});

test('4: a try that was not sent after a jump is made again at once', async () => {
  const g = app();
  g.o.motion = { ...flight };
  g.answers(200_000);
  await g.until(at(45, 30));
  g.o.motion = { ...flight, quantum: true };
  await g.until(at(46, 30));
  g.o.motion = { ...flight, speed: 200 };
  // a key is pressed while it types
  let cut = true;
  Object.defineProperty(g.o, 'held', { get: () => cut && g.clip.c.now.text === COMMAND, set: () => undefined });
  g.lines.length = 0;
  await g.until(at(46, 31));
  assert.match(g.lines.join(' | '), /interrupted/);
  cut = false;
  await g.until(at(46, 36));
  assert.match(g.lines.join(' | '), /answered/);
  // hands never still while it types: a few tries, then the gap again
  const h = app();
  h.o.motion = { ...flight };
  h.answers(200_000);
  await h.until(at(45, 30));
  h.o.motion = { ...flight, quantum: true };
  await h.until(at(46, 30));
  h.o.motion = { ...flight, speed: 200 };
  Object.defineProperty(h.o, 'held', { get: () => h.clip.c.now.text === COMMAND, set: () => undefined });
  h.lines.length = 0;
  await h.until(at(46, 55));
  // 2, 4, then 8 s apart
  assert.equal(h.lines.filter((l) => l.startsWith('asked')).length, 5);
});

test('5: after 20 s the settings say what is in the way, and stop saying it', async () => {
  const g = app({ files: true });
  g.o.motion = { ...flight };
  await g.until(at(45, 25) + BLOCKED_SAY_MS - 1000);
  assert.deepEqual(g.status, []);
  await g.until(at(45, 25) + BLOCKED_SAY_MS + 1000);
  const said = BLOCKED_TEXT['the clipboard holds something that could not be put back'];
  assert.equal(g.status.at(-1), said);
  // the settings are looked at: the game is no longer in front, the words stay
  g.o.front = false;
  await g.until(g.o.now + 40_000);
  assert.equal(g.status.at(-1), said);
  g.o.front = true;
  g.clip.set({ text: 'now text' });
  g.answers(1000);
  await g.until(g.o.now + 2000);
  assert.equal(g.status.at(-1), '');
  // an open chat: said too
  const m = app();
  m.o.motion = { ...flight };
  await m.until(at(45, 19));
  m.answers(1000);
  m.o.down.add(VK.enter);
  await m.step();
  m.o.down.clear();
  await m.until(at(45, 25) + BLOCKED_SAY_MS + 1000);
  assert.equal(m.status.at(-1), BLOCKED_TEXT['chat probably open']);
});

test('5: the route box says the position is being fetched; "lost" only when nothing is getting it', () => {
  const view = (fetching: boolean) => {
    const run = new RouteRun(route, T);
    const i = (now: number): RouteInput => ({ now, telemetry: true, system: 'nyx', path: [], jump: { phase: 'idle', distance: null, eta: null, spool: 0 }, me: null, speed: 0, fetching });
    run.view(i(T));
    return boxState(run.view(i(T + 6000)), null, '');
  };
  // the step stands and says where to; a moving sign where the distance will be
  assert.deepEqual([view(true).title, view(true).detail, view(true).busy], ['Fly down to Nyx I', 'Checking your position', true]);
  assert.equal(view(false).title, 'Position lost');
});

/**
 * The stretch of the log after the arrival: a screenshot, hands on the keys, the other screen, Alt+Tab. Seconds from
 * the moment the hands rest in the game until the first try.
 */
async function afterArrival(shot: boolean) {
  const g = app();
  g.o.motion = { ...flight };
  g.answers(200_000);
  await g.until(at(47, 30));
  g.o.motion = { ...flight, speed: 700, altitude: 200_000 };
  if (shot) g.clip.set({ image: 7 });
  // flying with a hand on the keys, then Alt+Tab to the other screen and back
  g.o.held = true;
  await g.until(at(49, 40));
  g.o.down.add(0x12);
  g.o.down.add(VK.tab);
  await g.step();
  g.o.down.clear();
  g.o.front = false;
  g.o.held = false;
  await g.until(at(49, 46));
  g.o.front = true;
  const back = g.o.now;
  const before = g.o.sent;
  while (g.o.sent === before && g.o.now < back + 400_000) await g.step();
  return Math.round((g.o.now - back) / 100) / 10;
}

test('7, 8: after Alt+Tab the first try comes with the first quiet moment, with or without a screenshot', async () => {
  for (const shot of [false, true]) {
    const s = await afterArrival(shot);
    console.log(`# first try ${s} s after coming back${shot ? ', a screenshot on the clipboard' : ''}`);
    assert.ok(s < 5, `${s}`);
  }
});

/** Standing with a fresh reading: nothing would be asked by need or by the clock. */
async function standing() {
  const g = app();
  g.o.motion = { ...flight, speed: 0, landed: true };
  g.answers(2);
  await g.until(at(45, 40));
  assert.match(g.lines.join(' | '), /answered/);
  g.lines.length = 0;
  return g;
}
const tries = (lines: string[]) => lines.filter((l) => l.startsWith('asked')).length;

test('route: a step that begins is asked for at once, a quarter second without a key being enough', async () => {
  const g = await standing();
  await g.until(at(45, 50));
  assert.equal(tries(g.lines), 0);
  // the route is set while a key goes down every 900 ms
  g.o.routeSince = g.o.now;
  const start = g.o.now;
  while (g.o.now < start + 3000 && !tries(g.lines)) {
    g.o.held = (g.o.now - start) % 900 < 100;
    await g.step();
  }
  assert.equal(tries(g.lines), 1, g.lines.join(' | '));
  assert.ok(g.o.now - start < 2500, `${g.o.now - start} ms`);
  g.o.held = false;
  await g.until(g.o.now + 20_000);
  assert.equal(tries(g.lines), 1, 'answered: nothing more for this step');
  // never while a key is held
  g.o.routeSince = g.o.now;
  g.o.held = true;
  await g.until(g.o.now + 20_000);
  assert.equal(tries(g.lines), 1);
});

test('route: keys and another window break tries off; the next good moment gets one, 2, 4, 8 s apart, none a failure', async () => {
  const g = await standing();
  await g.until(at(46, 30));
  let cut = 2;
  let was = false;
  Object.defineProperty(g.o, 'held', { get: () => {
    const typing = g.clip.c.now.text === COMMAND;
    if (was && !typing) cut--;
    was = typing;
    return cut > 0 && typing;
  }, set: () => undefined });
  g.o.routeSince = g.o.now;
  await g.until(g.o.now + 3000);
  assert.equal(tries(g.lines), 2, g.lines.join(' | '));
  g.o.front = false;
  await g.until(g.o.now + 10_000);
  assert.equal(g.auto.waitingFor, 'game not in front');
  assert.equal(tries(g.lines), 2, 'not while another window is in front');
  g.o.front = true;
  await g.until(g.o.now + 3000);
  assert.equal(g.auto.waitingFor, '');
  assert.match(g.lines.join(' | '), /interrupted.*interrupted.*answered/);
  assert.doesNotMatch(g.lines.join(' | '), /no answer|stopped/);
});

test('route: at most three quick tries a minute, and none after a try without an answer until the gap', async () => {
  const input = { now: T + 100_000, gapS: 30, liveSince: T, lastAskAt: T + 94_000, fixAt: T + 50_000, position: { error: 30, height: 0 }, situation: 'standing' as const, standingSince: T, arrivedAt: null, inTown: true, routeSince: T + 90_000 };
  assert.equal(needAsk({ ...input, hurry: true }), 'route');
  assert.equal(needAsk({ ...input, hurry: false }), null);
  assert.equal(needAsk({ ...input, hurry: true, lastAskAt: T + 96_000 }), null, 'never closer than 5 s');
  assert.equal(needAsk({ ...input, hurry: true, routeSince: null }), null);
  const lost = { ...input, position: null, routeSince: null, situation: 'flying' as const };
  assert.equal(needAsk({ ...lost, hurry: true }), 'lost');
});

test('route: after one unanswered try the next waits the normal gap, then needs no longer quiet', async () => {
  const g = await standing();
  g.answers(2);
  g.o.game = [];
  g.o.routeSince = g.o.now;
  await g.until(g.o.now + 5000);
  assert.match(g.lines.join(' | '), /no answer/);
  g.answers(2);
  const start = g.o.now;
  // a key every 900 ms from here on: never 1.5 s of quiet
  while (g.o.now < start + 40_000) {
    g.o.held = (g.o.now - start) % 900 < 100;
    await g.step();
  }
  assert.equal(tries(g.lines), 2, g.lines.join(' | '));
  assert.match(g.lines.join(' | '), /no answer.*asked.*answered/);
});

test('out of a ship: one reading at once, the second 15 s later, then every 30 s', () => {
  const watch = new SituationWatch();
  const facts = { gapS: 30, liveSince: T - 60_000, inTown: false };
  const carry = (readAt: number) => ({ ...startCarry(pointOf(nyx, { lat: 0, lon: 0, height: 0 }, T), readAt, 'nyx') });
  const at = (now: number, m: Motion, readAt: number, lastAskAt: number) => needAsk({ ...watch.next(m, carry(readAt), facts, now), now, lastAskAt, hurry: true });
  const foot = { ...flight, aboard: false, speed: 0 };
  assert.equal(at(T, { ...flight, landed: true, speed: 0 }, T - 5000, T - 5000), null);
  assert.equal(at(T + 6000, foot, T - 5000, T - 5000), 'foot', 'got out: at once');
  assert.equal(at(T + 16_000, foot, T + 7000, T + 7000), null);
  assert.equal(at(T + 22_000, foot, T + 7000, T + 7000), 'foot', 'the second, 15 s after the first');
  assert.equal(at(T + 40_000, foot, T + 23_000, T + 23_000), null);
  assert.equal(at(T + 53_000, foot, T + 23_000, T + 23_000), 'foot', 'then every 30 s');
});

