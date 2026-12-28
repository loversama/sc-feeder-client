import { test } from 'node:test';
import assert from 'node:assert/strict';
import { notePeriod, offlineAt, onlineLines, type OfflinePeriod } from '../../shared/offline-periods';
import { logGate } from '../../electron/modules/offline-gate';
import { LogPieceQueue } from '../../electron/modules/log-piece-queue';

const T = Date.parse('2026-12-28T10:00:00.000Z');
const line = (minute: number, text: string) => `<${new Date(T + minute * 60_000).toISOString()}> ${text}\n`;

function setup(periods: OfflinePeriod[] = []) {
  const s = { periods, offline: false, sent: [] as string[], done: 0, held: 0 };
  const queue = new LogPieceQueue({
    ready: () => !s.offline,
    acks: () => false,
    send: (p) => (s.sent.push(p.chunk), true),
  });
  const add = logGate(() => s.periods, queue);
  const hooks = { onSent: () => s.done++, onDropped: () => s.held++ };
  const offline = (on: boolean, minute: number) => ((s.offline = on), (s.periods = notePeriod(s.periods, on, T + minute * 60_000)));
  return { s, queue, add: (text: string, channel?: string) => add(text, channel, hooks), offline };
}

test('offline periods: opened and closed by the setting, once each', () => {
  let p = notePeriod([], true, 5);
  assert.equal(notePeriod(p, true, 6), p);
  p = notePeriod(p, false, 9);
  assert.deepEqual(p, [{ from: 5, to: 9 }]);
  assert.equal(notePeriod(p, false, 10), p);
  assert.deepEqual([4, 5, 8, 9].map((t) => offlineAt(p, t)), [false, true, true, false]);
});

test('offline lines: a line without a time follows the one before, also across two reads', () => {
  const periods = [{ from: T + 60_000, to: T + 120_000 }];
  const a = onlineLines(line(0, 'a') + '  a2\n' + line(1, 'b') + '  b2\n', periods, false);
  assert.equal(a.text, line(0, 'a') + '  a2\n');
  assert.equal(onlineLines('  b3\n' + line(2, 'c'), periods, a.last).text, line(2, 'c'));
  assert.equal(onlineLines('no time\n', [], true).text, 'no time\n');
});

test('offline mode: what is written while it is on never goes out after switching back', () => {
  const g = setup();
  g.add(line(0, 'before'), 'LIVE');
  g.offline(true, 1);
  g.add(line(2, 'private'), 'LIVE');
  g.offline(false, 3);
  g.add(line(2, 'private, read late') + line(4, 'after'), 'LIVE');
  assert.deepEqual(g.s.sent, [line(0, 'before'), line(4, 'after')]);
  assert.equal(g.s.done, 3);
});

test('offline mode: old logs read later, after a restart too, leave the offline lines out', () => {
  const g = setup([{ from: T + 60_000, to: T + 180_000 }]);
  g.add(line(2, 'private'));
  assert.equal(g.s.done, 1); // counted as done: never asked for again
  g.add(line(0, 'old') + line(2, 'private') + line(3, 'old again'));
  g.queue.pump();
  assert.deepEqual(g.s.sent, [line(0, 'old') + line(3, 'old again')]);
});

test('offline mode: what waited when it was switched on goes only once it is off', () => {
  const g = setup();
  g.s.offline = true; // the server is away, nothing leaves yet
  g.add(line(0, 'waiting'), 'LIVE');
  g.offline(true, 1);
  g.add(line(2, 'private'), 'LIVE');
  g.queue.pump();
  assert.deepEqual(g.s.sent, []);
  assert.equal(g.s.held, 1); // the log position stays behind the waiting piece
  g.offline(false, 3);
  g.queue.pump();
  assert.deepEqual(g.s.sent, [line(0, 'waiting')]);
});
