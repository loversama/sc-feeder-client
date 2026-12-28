/** What a redraw of the feed costs: no new formatter per row, no new story for an unchanged event, no log lines. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feedTime } from '../../src/components/feed/feed-time';
import { keptPer } from '../../src/components/feed/kept';

test('the row time reads as before', () => {
  const now = new Date(2026, 5, 15, 12, 0, 0);
  const o: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false };
  for (const d of [new Date(2026, 5, 15, 9, 5, 7), new Date(2026, 1, 3, 23, 59, 1), new Date(2024, 11, 31, 0, 0, 0)]) {
    const day = d.toDateString() === now.toDateString() ? '' : `${d.toLocaleDateString([], { day: 'numeric', month: 'short', ...(d.getFullYear() === 2026 ? {} : { year: 'numeric' }) })} `;
    assert.equal(feedTime(d.toISOString(), now), day + d.toLocaleTimeString([], o));
  }
  assert.equal(feedTime(''), '');
  assert.equal(feedTime('not a time'), 'Invalid Time');
});

test('a full feed of times builds no formatter per row', () => {
  feedTime(new Date().toISOString());
  const own = [Date.prototype.toLocaleTimeString, Date.prototype.toLocaleDateString, Intl.DateTimeFormat] as const;
  let built = 0;
  const count = () => { built++; return ''; };
  Date.prototype.toLocaleTimeString = count;
  Date.prototype.toLocaleDateString = count;
  (Intl as any).DateTimeFormat = count;
  try {
    for (let i = 0; i < 100; i++) feedTime(new Date(Date.now() - i * 86_400_000).toISOString());
  } finally {
    Date.prototype.toLocaleTimeString = own[0];
    Date.prototype.toLocaleDateString = own[1];
    (Intl as any).DateTimeFormat = own[2];
  }
  assert.equal(built, 0);
});

test('an unchanged event keeps its story', () => {
  let made = 0;
  const story = keptPer((e: { id: string }) => ({ of: e.id, n: ++made }));
  const a = { id: 'a' };
  assert.equal(story(a), story(a));
  assert.notEqual(story({ id: 'a' }), story(a)); // an updated event is a new object
  assert.equal(made, 2);
});

test('the feed uses both, and writes nothing while it looks up names', () => {
  const feed = fs.readFileSync('src/components/KillFeed.vue', 'utf8');
  assert.match(feed, /:story="storyOf\.other\(item\.event\)"/);
  assert.match(feed, /:story="storyOf\.bump\(item\.event\)"/);
  assert.doesNotMatch(feed, /toLocale(Time|Date)String/);
  assert.doesNotMatch(feed, /console\.log\(`\[(DISPLAY|NPC Check)\]/);
});
