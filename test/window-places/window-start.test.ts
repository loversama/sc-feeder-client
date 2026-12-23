import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapSharePromptIn } from '../../shared/map-share-prompt';
import { BOTH_ONCE, covers, feedMayBeInFront, firstPlaces, openWindows, startWindows } from '../../shared/window-start';

const both = { feed: true, main: true };
const saved = (feed: unknown, main: unknown, more: object = {}) => ({ once: BOTH_ONCE, restore: true, feed, main, ...more });

test('the first start, and the first one after the update: both, whatever was saved', () => {
  assert.deepEqual(startWindows({}), both);
  assert.deepEqual(startWindows({ restore: true, feed: true, main: false }), both);
});

test('afterwards exactly what was open: both, only the feed, only the big window', () => {
  assert.deepEqual(startWindows(saved(true, true)), both);
  assert.deepEqual(startWindows(saved(true, false)), { feed: true, main: false });
  assert.deepEqual(startWindows(saved(false, true)), { feed: false, main: true });
});

test('not sure: both', () => {
  assert.deepEqual(startWindows(saved(false, false)), both, 'neither was open');
  for (const odd of [undefined, null, 'no', 0, {}]) {
    assert.deepEqual(startWindows(saved(odd, false)), both, `feed ${String(odd)}`);
    assert.deepEqual(startWindows(saved(false, odd)), both, `big window ${String(odd)}`);
  }
  assert.deepEqual(startWindows(saved(true, false, { restore: false })), both, '"restore windows" off');
  assert.deepEqual(startWindows(saved(true, false, { once: 'yes' })), both, 'a mark we do not know');
});

test('tray and second start bring what is open, else both', () => {
  assert.deepEqual(openWindows(false, true), { feed: false, main: true });
  assert.deepEqual(openWindows(false, false), both);
});

const screens = { fullHd: { x: 0, y: 0, width: 1920, height: 1040 }, laptop: { x: 0, y: 0, width: 1366, height: 728 }, scaled: { x: 0, y: 0, width: 1536, height: 816 }, scaledMore: { x: 0, y: 0, width: 1280, height: 672 }, left: { x: -1920, y: 0, width: 1920, height: 1040 } };
const usual = (a: (typeof screens)['fullHd']) => ({ x: a.x + Math.round((a.width - 600) / 2), y: a.y + Math.round(a.height * 0.05), width: 600, height: Math.floor(a.height * 0.9) });
const inside = (r: { x: number; y: number; width: number; height: number }, a: typeof r) => r.x >= a.x && r.y >= a.y && r.x + r.width <= a.x + a.width && r.y + r.height <= a.y + a.height;

test('first start: side by side on the same screen, neither covering the other', () => {
  for (const [name, a] of Object.entries(screens)) {
    const p = firstPlaces(a, usual(a), true);
    assert.ok(p.beside && !covers(p.feed, p.main), name);
    assert.ok(inside(p.feed, a) && inside(p.main, a), name);
    assert.deepEqual([p.main.y, p.main.height], [p.feed.y, p.feed.height], `${name}: same top and bottom edge`);
  }
  assert.equal(firstPlaces(screens.laptop, usual(screens.laptop), true).main.width, 742);
});

test('a feed with a saved place stays put; the buttons of both stay free wherever it is', () => {
  for (const [name, a] of Object.entries(screens)) {
    for (let x = a.x; x <= a.x + a.width - 400; x += 17) {
      for (const width of [400, 600, 900]) {
        if (x + width > a.x + a.width) continue;
        const feed = { x, y: a.y, width, height: a.height };
        const p = firstPlaces(a, feed, false);
        assert.deepEqual(p.feed, feed);
        assert.ok(inside(p.main, a), `${name} ${x} ${width}`);
        assert.deepEqual([p.main.y, p.main.height], [feed.y, feed.height]);
        if (p.beside) assert.ok(!covers(p.main, feed), `${name} ${x} ${width}: covered`);
        // behind the feed, which has the focus
        else if (!feedMayBeInFront(feed, p.main)) {
          // only a feed made very wide: no edge keeps them free, so the big window stays in front
          assert.ok(width > 600, `${name} ${x} ${width}: buttons hidden`);
        }
      }
    }
  }
});

test('the map sharing question: in the feed, and in the big window only while the feed is closed', () => {
  assert.equal(mapSharePromptIn('feed', true, true), true);
  assert.equal(mapSharePromptIn('big', true, true), false);
  assert.equal(mapSharePromptIn('big', true, false), true);
  assert.equal(mapSharePromptIn('big', false, false), false, 'answered: gone in both');
  assert.equal(mapSharePromptIn('feed', false, true), false);
});
