import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LogPieceQueue, MAX_PIECE_CHARS, MAX_UNANSWERED, type Piece, type PieceAnswer } from '../../electron/modules/log-piece-queue';

const wait = (ms = 15) => new Promise((r) => setTimeout(r, ms));

/** A server that stores a number once, and can be taken away in the middle. */
function make(o: { acks?: boolean; maxPieces?: number; maxChars?: number } = {}) {
  const s = { up: true, acks: o.acks ?? true, sent: [] as Piece[], stored: [] as string[], taken: new Set<number>(), answer: null as ((a: PieceAnswer) => void) | null };
  const q = new LogPieceQueue({
    ready: () => s.up,
    acks: () => s.acks,
    send: (p, onAnswer) => {
      s.sent.push(p);
      s.answer = onAnswer ?? null;
      return true;
    },
    retryMs: 1,
    maxPieces: o.maxPieces,
    maxChars: o.maxChars,
  });
  /** The server stores what it got last and says so (or the answer gets lost). */
  const store = (said: PieceAnswer | 'lost' = { ok: true }) => {
    const p = s.sent.at(-1)!;
    if (!s.taken.has(p.piece!)) s.taken.add(p.piece!), s.stored.push(p.chunk);
    const answer = s.answer!;
    s.answer = null;
    answer(said === 'lost' ? undefined : said);
  };
  const restart = () => ((s.up = false), q.lost());
  const back = () => ((s.up = true), q.pump());
  return { q, s, store, restart, back };
}

test('one at a time and in order; sent only once the server says it stored it', () => {
  const { q, s, store } = make();
  const sent: number[] = [];
  for (const n of [1, 2, 3]) q.add(`line ${n}`, 'LIVE', { onSent: () => sent.push(n) });
  assert.equal(s.sent.length, 1);
  assert.deepEqual(sent, []);
  store();
  store();
  store();
  assert.deepEqual([sent, s.stored, q.waiting], [[1, 2, 3], ['line 1', 'line 2', 'line 3'], 0]);
});

test('a server restart in the middle of a burst: nothing lost, the same numbers again', () => {
  const { q, s, store, restart, back } = make();
  for (const n of [1, 2, 3]) q.add(`line ${n}`, 'LIVE');
  store();
  restart(); // 2 was on its way
  q.add('line 4', 'LIVE');
  assert.equal(s.sent.length, 2);
  back();
  assert.equal(s.sent[2].piece, s.sent[1].piece);
  store();
  store();
  store();
  assert.deepEqual(s.stored, ['line 1', 'line 2', 'line 3', 'line 4']);
});

test('acknowledgement lost: sent again, stored once', async () => {
  const { q, s, store } = make();
  q.add('line 1', 'LIVE');
  q.add('line 2', 'LIVE');
  store('lost');
  await wait();
  assert.equal(s.sent[1].piece, s.sent[0].piece);
  store();
  store();
  assert.deepEqual(s.stored, ['line 1', 'line 2']);
});

test('an answer from before the restart counts for nothing', () => {
  const { q, s, restart, back } = make();
  let sent = 0;
  q.add('line 1', 'LIVE', { onSent: () => sent++ });
  const late = s.answer!;
  restart();
  back();
  late({ ok: true });
  assert.deepEqual([sent, q.waiting], [0, 1]);
});

test('"never" drops it', () => {
  const { q, s, store } = make();
  let dropped = 0;
  q.add('no', 'LIVE', { onDropped: () => dropped++ });
  q.add('next', 'LIVE');
  store({ ok: false, final: true });
  assert.deepEqual([dropped, s.sent.at(-1)!.chunk], [1, 'next']);
});

test('a shaky line throws nothing away', () => {
  const { q, s, store, restart, back } = make();
  let dropped = 0;
  q.add('line', 'LIVE', { onDropped: () => dropped++ });
  for (let i = 0; i < MAX_UNANSWERED * 3; i++) restart(), back();
  store();
  assert.deepEqual([dropped, s.stored], [0, ['line']]);
});

test('a piece never answered while the connection is up is given up, and the next one goes', async () => {
  const { q, s } = make();
  let dropped = 0;
  q.add('mute', 'LIVE', { onDropped: () => dropped++ });
  q.add('next', 'LIVE');
  for (let i = 0; i < MAX_UNANSWERED; i++) {
    const answer = s.answer!;
    s.answer = null;
    answer(undefined);
    while (!s.answer) await wait(5);
  }
  assert.deepEqual([dropped, s.sent.at(-1)!.chunk], [1, 'next']);
});

test('a large text is cut at line ends, in order, and counts as sent with its last part', () => {
  const { q, s, store } = make();
  const line = `${'x'.repeat(999)}\n`;
  const text = line.repeat(1000);
  let sent = 0;
  q.add(text, 'LIVE', { onSent: () => sent++ });
  while (q.waiting) {
    assert.equal(sent, 0);
    store();
  }
  assert.ok(s.stored.length === 3 && s.stored.every((p) => p.length <= MAX_PIECE_CHARS && p.endsWith('\n')));
  assert.equal(sent, 1);
  assert.equal(s.stored.join('') === text, true);
});

test('the running game goes before old logs', () => {
  const { q, s, store } = make();
  q.add('old 1');
  q.add('old 2');
  q.add('live', 'LIVE');
  assert.equal(q.waitingOld, 2);
  store();
  assert.equal(s.sent[1].chunk, 'live');
});

test('a server without acknowledgements: as before, no numbers', async () => {
  const { q, s } = make({ acks: false });
  let sent = 0;
  q.add('line 1', 'LIVE', { onSent: () => sent++ });
  q.add('line 2', 'LIVE', { onSent: () => sent++ });
  await wait(120);
  assert.deepEqual([sent, q.waiting, s.sent.map((p) => p.piece)], [2, 0, [undefined, undefined]]);
});

test('memory is bounded: the oldest waiting piece goes, never the one on its way', () => {
  for (const limit of [{ maxPieces: 2 }, { maxChars: 2 }]) {
    const { q, s, store } = make(limit);
    const dropped: string[] = [];
    for (const c of ['a', 'b', 'c']) q.add(c, 'LIVE', { onDropped: () => dropped.push(c) });
    assert.deepEqual(dropped, ['b']);
    store();
    store();
    assert.deepEqual(s.stored, ['a', 'c']);
  }
});

test('numbers start from the clock: after an app restart no new piece is taken for an old one', () => {
  const first = make();
  first.q.add('line', 'LIVE');
  const before = first.s.sent[0].piece!;
  assert.ok(before >= (Date.now() - 1000) * 1000 && Number.isSafeInteger(before));
  const realNow = Date.now;
  Date.now = () => realNow() + 5;
  try {
    const restarted = make();
    restarted.q.add('line', 'LIVE');
    assert.ok(restarted.s.sent[0].piece! > before);
  } finally {
    Date.now = realNow;
  }
});
