import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEED_LIVE_MAX, newestFirst, olderPage, trimLive } from '../../shared/feed-window';

const at = (n: number) => ({ id: `e${n}`, timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, n)).toISOString() });
const top = { atTop: true, windowOffset: 0, searching: false, filtered: false };

test('newest first, whatever order they came in', () => {
  assert.deepEqual(newestFirst([at(2), at(9), at(5)]).map((e) => e.id), ['e9', 'e5', 'e2']);
});

test('at the top the list stops at the newest rows', () => {
  const list = [...Array(FEED_LIVE_MAX + 3).keys()].map(at); // oldest first: the order must not matter
  const kept = trimLive(list, top);
  assert.equal(kept.length, FEED_LIVE_MAX);
  assert.equal(kept[0].id, `e${FEED_LIVE_MAX + 2}`);
  assert.equal(kept.at(-1)!.id, 'e3');
});

test('never while the player reads further down, searches or filters', () => {
  const list = [...Array(FEED_LIVE_MAX + 3).keys()].map(at);
  for (const view of [{ ...top, atTop: false }, { ...top, windowOffset: 25 }, { ...top, searching: true }, { ...top, filtered: true }]) assert.equal(trimLive(list, view), list);
});

test('the next older page starts inside what is held: no gap, and the doubles go by id', () => {
  const history = [...Array(600).keys()].reverse().map(at); // as the database: newest first
  for (const [skipped, held] of [[0, FEED_LIVE_MAX], [25, FEED_LIVE_MAX], [0, 4]]) {
    const shown = history.slice(skipped, skipped + held);
    const { limit, offset } = olderPage(skipped, held);
    const ids = new Set(shown.map((e) => e.id));
    const added = history.slice(offset, offset + limit).filter((e) => !ids.has(e.id));
    assert.deepEqual([...shown, ...added], history.slice(skipped, skipped + held + 25));
  }
});

test('equal times keep one order, whatever came in first', () => {
  const [a, b] = [{ ...at(3), id: 'a' }, { ...at(3), id: 'b' }];
  assert.deepEqual(newestFirst([b, a]).map((e) => e.id), newestFirst([a, b]).map((e) => e.id));
});
