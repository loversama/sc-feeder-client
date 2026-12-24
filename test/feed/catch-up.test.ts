/** What happened while VOIDLOG was closed comes into the feed once, silently, and nothing is skipped. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FeedCatchUp } from '../../electron/modules/feed-catch-up';

function app(answers: any[], start: { user?: string | null; saved?: Record<string, string> } = {}) {
  const log: string[] = [];
  const s = { user: start.user === undefined ? 'a' : start.user, saved: { ...(start.saved ?? {}) } as Record<string, string>, asked: [] as any[], log };
  const c = new FeedCatchUp({
    userId: () => s.user, ask: async (since) => { s.asked.push(since); return answers.shift(); },
    caughtUp: (u) => s.saved[u], setCaughtUp: (u, at) => { s.saved[u] = at; },
    take: async (e: any) => { log.push(e.id); if (e.bad) throw new Error('bad'); },
    hold: (on) => { log.push(on ? 'hold' : 'go'); }, reload: () => { log.push('reload'); }, wait: async () => {},
  });
  return { c, s };
}
const now = '2026-12-24T02:00:00.000Z';

test('asks from a little before the last time, takes all in order and shows them once', async () => {
  const { c, s } = app([{ ok: true, now, events: [{ id: '1' }, { id: '2', bad: true }, { id: '3' }] }], { saved: { a: '2026-12-24T01:10:00.000Z' } });
  assert.equal(await c.connected(), 3);
  assert.deepEqual(s.asked, ['2026-12-24T01:08:00.000Z']);
  assert.deepEqual(s.log, ['hold', '1', '2', '3', 'go', 'reload']);
  assert.equal(s.saved.a, now);
});

test('no answer: asks again, and the gap stays noted until one comes', async () => {
  const { c, s } = app([undefined, { ok: false }, undefined], { saved: { a: '2026-12-24T01:10:00.000Z' } });
  assert.equal(await c.connected(), 0);
  c.live(Date.parse(now));
  assert.equal(s.asked.length, 3);
  assert.equal(s.saved.a, '2026-12-24T01:10:00.000Z');
  assert.deepEqual(s.log, []);
});

test('a live event moves the mark only on a connection without a gap', async () => {
  const { c, s } = app([{ ok: true, now, events: [] }]);
  await c.connected();
  assert.deepEqual(s.log, []); // nothing missed: the feed is left alone
  const later = Date.now() + 120_000;
  c.live(later);
  assert.equal(s.saved.a, new Date(later).toISOString());
  c.disconnected();
  c.live(later + 120_000);
  assert.equal(s.saved.a, new Date(later).toISOString());
});

test('guests ask nothing, and another account never gets the first one’s events', async () => {
  const guest = app([], { user: null });
  await guest.c.connected();
  assert.deepEqual(guest.s.asked, []);
  const { c, s } = app([{ ok: true, now, events: [{ id: '1' }] }]);
  const run = c.connected();
  s.user = 'b';
  assert.equal(await run, 0);
  assert.deepEqual(s.log, []);
  assert.deepEqual(s.saved, {});
});
