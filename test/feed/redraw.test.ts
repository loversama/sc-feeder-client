/** What a redraw of the feed costs: no new formatter per row, no new story for an unchanged event, no log lines. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { feedTime } from '../../src/components/feed/feed-time';
import { keptPer } from '../../src/components/feed/kept';
import { feedStories } from '../../src/components/feed/stories';
import { registerPlaces } from '../../shared/places';
import { reactive, ref } from 'vue';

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

test('an unchanged event keeps its story, another object with the same words gets its own', () => {
  let made = 0;
  const story = keptPer((e: { id: string }) => ({ of: e.id, n: ++made }), (e) => e.id);
  const a = { id: 'a' };
  assert.equal(story(a), story(a));
  assert.notEqual(story({ id: 'a' }), story(a));
  assert.equal(made, 2);
});

const death = () => ({ id: 'd1', timestamp: '2026-01-01T00:00:00.000Z', killers: ['Test_Bo'], victims: ['Test_Ava'], deathType: 'Combat', weapon: 'made_up_gun', location: 'Made_Up_Rock', eventType: 'death', eventData: {}, metadata: {} }) as any;
function feed() {
  const names = ref(new Map<string, string>());
  const me = ref('');
  const options = { get me() { return me.value; }, name: (id: string) => names.value.get(id) ?? id, isNpc: () => false };
  return { names, me, stories: feedStories(options, () => [names.value]) };
}

test('an event edited in place gets a new story', () => {
  const { stories } = feed();
  const e = death();
  const first = stories.value.other(e);
  assert.equal(stories.value.other(e), first);
  e.killers = ['Test_Cy'];
  assert.equal(stories.value.other(e).who?.name, 'Test_Cy');
});

test('names, places and your own name that arrive later are used', () => {
  const { names, me, stories } = feed();
  const e = death();
  assert.equal(stories.value.other(e).weapon?.name, 'made_up_gun');
  names.value = new Map([['made_up_gun', 'Made Up Gun']]);
  assert.equal(stories.value.other(e).weapon?.name, 'Made Up Gun');
  (names.value as Map<string, string>).clear(); // the definitions were updated
  assert.equal(stories.value.other(e).weapon?.name, 'made_up_gun');
  me.value = 'Test_Ava';
  assert.equal(stories.value.other(e).whom?.you, true);
  const before = stories.value.other(e).place?.name;
  registerPlaces([{ id: 'made-up-rock', name: 'Made Up Place', kind: 'outpost', system: 'Stanton', aliases: ['Made_Up_Rock'] } as any]);
  assert.notEqual(stories.value.other(e).place?.name, before);
  assert.equal(stories.value.other(e).place?.name, 'Made Up Place');
});

test('the feed uses both, and writes nothing while it looks up names', () => {
  const feed = fs.readFileSync('src/components/KillFeed.vue', 'utf8');
  assert.match(feed, /:story="storyOf\.other\(item\.event\)"/);
  assert.match(feed, /const storyOf = feedStories\(storyOptions, \(\) => \[entityResolutionCache\.value, entityDisplayCache\.value, npcStatusCache\.value\]\);/);
  assert.match(feed, /:story="storyOf\.bump\(item\.event\)"/);
  assert.doesNotMatch(feed, /toLocale(Time|Date)String/);
  assert.doesNotMatch(feed, /console\.log\(`\[(DISPLAY|NPC Check)\]/);
});
