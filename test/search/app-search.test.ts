import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createWikiIndex } from '../../electron/modules/wiki-index';
import { safeSitePath, sectionOfUrl } from '../../shared/main-view';
import { siteSearch } from '../../electron/modules/search-request';
import { useSearch } from '../../src/main-window/useSearch';
import { columnCount, hasMore, layout, pageCount, step, walkOrder } from '../../shared/search/searchLayout';
import { readAnswer, viewOf } from '../../shared/search/searchCore';

const examples: Record<string, any> = JSON.parse(readFileSync('test/search/examples.json', 'utf8'));
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('every page in the examples opens in the app, and wiki pages light the Wiki tab', () => {
  const rows = Object.values(examples).flatMap((a) => a.results);
  assert.ok(rows.length > 10);
  for (const r of rows) {
    assert.equal(safeSitePath(r.page), r.page, r.page);
    if (r.group === 'wiki' && r.kind !== 'mission') assert.equal(sectionOfUrl('https://voidlog.gg' + r.page), r.page.startsWith('/map') ? 'map' : 'wiki', r.page);
  }
});

test('the request: the new address, 7 of a kind, or one kind in pages, no sign-in', async () => {
  const seen: Array<[string, RequestInit]> = [];
  const search = siteSearch((async (url: string, init: RequestInit) => (seen.push([url, init]), reply({ v: 1 }))) as typeof fetch, () => 'https://api.test');
  assert.deepEqual(await search('  p4 ar  '), { success: true, data: { v: 1 } });
  assert.equal(seen[0][0], 'https://api.test/api/search/all?q=p4+ar&limit=100&per=7');
  assert.equal(seen[0][1].headers, undefined);
  assert.ok(seen[0][1].signal, 'it ends by itself');
  await search('x');
  assert.equal(seen.length, 1, 'one letter asks nothing');
  await search('p4', { kind: 'armour', page: 2 });
  assert.equal(seen[1][0], 'https://api.test/api/search/all?q=p4&kind=armour&limit=24&page=2');
  await search('p4', { kind: '../x', page: -3 });
  assert.equal(seen[2][0], 'https://api.test/api/search/all?q=p4&limit=100&per=7', 'an unknown kind asks for everything');
});

test('a failure carries no text of the search; a newer search ends the older one', async () => {
  assert.deepEqual(await siteSearch((async () => reply({}, 503)) as typeof fetch, () => 'https://api.test')('gladius'), { success: false, status: 503 });
  assert.deepEqual(await siteSearch((async (url: string) => { throw new Error(`cannot reach ${url}`); }) as typeof fetch, () => 'https://api.test')('gladius'), { success: false });
  let first = true;
  const search = siteSearch(((_u: string, init: RequestInit) => {
    if (!first) return Promise.resolve(reply({ v: 1 }));
    first = false;
    return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
  }) as typeof fetch, () => 'https://api.test');
  const older = search('gladius');
  await search('gladius v');
  assert.deepEqual(await older, { success: false, superseded: true });
});

test('no search text in any log', () => {
  const read = (p: string) => readFileSync(p, 'utf8');
  assert.doesNotMatch(read('electron/modules/search-request.ts'), /logger|console\./);
  // The dropdown's module sees the text too: its one log line is about the page not loading.
  assert.equal([...read('electron/modules/search-drop.ts').matchAll(/logger\.|console\./g)].length, 1);
  const handlers = read('electron/enhanced-ipc-handlers.ts');
  const handler = handlers.slice(handlers.indexOf("'search-api:query'"), handlers.indexOf('\n    });', handlers.indexOf("'search-api:query'")));
  assert.equal([...handler.matchAll(/logger\./g)].length, 1);
  assert.doesNotMatch(handler.slice(handler.indexOf('logger.')).split('\n')[0], /query/);
  assert.doesNotMatch(handler, /Authorization|getCurrentAuthTokens/);
});

const all = () => readAnswer(examples[Object.keys(examples).find((k) => k.startsWith('everything'))!])!;

test('the best match stands first, panels fill the shortest column, arrows walk column by column', () => {
  const answer = all();
  for (const n of [1, 2, 3]) {
    const cols = layout(answer, n);
    assert.equal(cols.length, n);
    assert.equal(cols[0][0].best?.name, 'Hurston');
    const walked = walkOrder(cols);
    assert.equal(walked.length, answer.results.length, 'every result once, the best one not again in its group');
    assert.equal(new Set(walked.map((r) => r.id)).size, walked.length);
  }
  assert.ok(layout(answer, 3).every((c) => c.length), 'no column stays empty while panels wait');
  assert.equal(walkOrder(layout({ ...answer, similar: true }, 1))[0], answer.results[0]);
  assert.equal(layout({ ...answer, similar: true }, 1)[0][0].best, undefined, 'a guess is not shown large');
  assert.deepEqual(layout(null, 2), [[], []]);
});

test('columns, the picked row and pages', () => {
  assert.deepEqual([420, 619, 620, 959, 960, 1600].map(columnCount), [1, 1, 2, 2, 3, 3]);
  assert.equal(pageCount({ total: 22, more: false }, 1, 22, 24), 1);
  assert.equal(pageCount({ total: 25, more: false }, 1, 24, 24), 2);
  assert.equal(pageCount({ total: 50, more: true }, 3, 24, 24), 4, 'more than the total says: a full page has a next one');
  assert.equal(pageCount(undefined, 1, 0, 24), 1);
});

const named = (start: string) => examples[Object.keys(examples).find((k) => k.startsWith(start))!];
/** The real useSearch against a server that answers when the test says so. */
function rig(t: any) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked: unknown[][] = [], opened: string[] = [], pending: Array<(v: unknown) => void> = [];
  (globalThis as any).window = { logMonitorApi: { invoke: (_c: string, ...args: unknown[]) => (asked.push(args), new Promise((r) => pending.push(r))) } };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  const s = useSearch((p) => opened.push(p));
  const settle = () => new Promise((r) => setImmediate(r));
  return {
    s, asked, opened, settle,
    type: (q: string) => { s.query.value = q; s.input(); },
    key: (k: string) => s.key({ key: k, preventDefault() {} } as KeyboardEvent),
    wait: (ms: number) => t.mock.timers.tick(ms),
    answer: async (data: unknown = all()) => { t.mock.timers.tick(300); pending.shift()!({ success: true, data }); await settle(); },
    fail: async () => { t.mock.timers.tick(300); pending.shift()!({ success: false }); await settle(); },
  };
}

test('rows of an older text can be neither picked nor opened', async (t) => {
  const r = rig(t);
  r.type('hurs');
  await r.answer();
  assert.equal(r.s.state.value.selected, 0, 'the first row is picked at once');
  r.type('p4');
  r.key('ArrowDown');
  r.s.select(2);
  assert.equal(r.s.state.value.selected, -1);
});

test('similar names: Enter opens nothing until a row is picked', async (t) => {
  const r = rig(t);
  r.type('gladuis');
  r.key('Enter');
  await r.answer(named('typo'));
  assert.equal(r.s.state.value.selected, -1);
  r.key('Enter');
  await r.settle();
  assert.deepEqual(r.opened, []);
  r.key('ArrowDown');
  r.key('Enter');
  await r.settle();
  assert.equal(r.opened.length, 1);
});

test('Enter before the answer waits at most one second, and never opens an older row', async (t) => {
  const r = rig(t);
  r.type('gladius');
  await r.answer({ ...named('typo'), similar: false });
  r.type('p4');
  r.key('Enter');
  assert.deepEqual(r.opened, []);
  await r.answer(named('suggest'));
  assert.equal(r.opened.length, 1);
  assert.match(r.opened[0], /behr_rifle/);

  r.type('hurston');
  r.key('Enter');
  r.wait(1100);
  await r.answer();
  assert.equal(r.opened.length, 1, 'too late: the rows only appear');

  r.type('gladius');
  r.key('Enter');
  r.type('gladius v');
  await r.answer();
  assert.equal(r.opened.length, 1, 'typing on takes the Enter back');
});

test('a filter keeps the old layout until its answer is there, and the filter row outlives an error', async (t) => {
  const r = rig(t);
  r.type('hurs');
  await r.answer();
  r.s.show('armour', 2);
  assert.equal(r.s.view.value.kind, null, 'mixed rows are not drawn as armour');
  await r.answer();
  assert.deepEqual(r.asked.at(-1), ['hurs', { kind: 'armour', page: 2 }]);
  assert.deepEqual(r.s.view.value, { kind: 'armour', page: 2 });
  r.s.show(null);
  assert.equal(r.s.view.value.kind, 'armour');
  await r.fail();
  assert.equal(r.s.kinds.value.length, all().kinds.length);
  r.type('hurston');
  assert.equal(r.s.kind.value, null);
  r.key('Escape');
  assert.equal(r.s.open.value, false);
});

test('arrows go round; from nothing picked they take the first or the last', async (t) => {
  assert.deepEqual([step(0, -1, 3), step(2, 1, 3), step(-1, 1, 3), step(-1, -1, 3), step(0, 1, 0)], [2, 0, 0, 2, -1]);
  const r = rig(t);
  r.type('gladuis');
  await r.answer(named('typo'));
  r.key('ArrowUp');
  assert.equal(r.s.state.value.selected, r.s.order.value.length - 1);
  r.key('ArrowDown');
  assert.equal(r.s.state.value.selected, 0);
});

test('a server just started (503): "did not answer", never "nothing found", and Try again asks again', async (t) => {
  const reply = await siteSearch((async () => new Response('Search is not ready yet', { status: 503 })) as typeof fetch, () => 'https://api.test')('hurston');
  assert.deepEqual(reply, { success: false, status: 503 });
  const r = rig(t);
  r.type('hurston');
  await r.answer();
  r.type('p4');
  await r.fail();
  assert.equal(viewOf(r.s.state.value), 'error');
  assert.deepEqual(r.s.kinds.value, [], 'no filters of the text before');
  r.s.retry();
  await r.answer(named('suggest'));
  assert.equal(r.asked.length, 3);
  assert.equal(viewOf(r.s.state.value), 'results');
});


test('a group shows 6 beside the large card and says when there is more', () => {
  const rows = Array.from({ length: 7 }, (_, i) => ({ ...all().results[0], id: `l${i}` }));
  const answer = { ...all(), results: rows, kinds: [{ kind: 'location' as const, label: 'Locations', total: 7, more: false }] };
  const cols = layout(answer, 1);
  assert.equal(walkOrder(cols).length, 7);
  assert.equal(hasMore(cols[0][1].group!, cols), false, 'all 7 are on screen');
  const eight = layout({ ...answer, kinds: [{ ...answer.kinds[0], total: 8 }] }, 1);
  assert.equal(hasMore(eight[0][1].group!, eight), true);
});

test("with=: the kinds the website's index names, known ones only, and the search never waits for them", async () => {
  const file = join(mkdtempSync(join(tmpdir(), 'kinds-')), 'wiki-index.json');
  let index: unknown = 'down', clock = 0, release: (() => void) | null = null;
  const seen: string[] = [];
  const fetch_ = (async (url: string) => {
    if (!url.endsWith('/wiki-index')) return (seen.push(new URL(url).searchParams.get('with') ?? '-'), reply({ v: 1 }));
    if (index === 'down') throw new Error('unreachable');
    if (index === 'slow') await new Promise<void>((done) => { release = done; });
    return reply({ armour: ['TEST_Helmet'], weapons: {}, ...(index === 'none' || index === 'slow' ? {} : { searchKinds: index }) });
  }) as typeof fetch;
  const wiki = createWikiIndex({ base: 'https://site.test', file, warn: () => {}, fetch: fetch_, now: () => clock });
  const search = siteSearch(fetch_, () => 'https://api.test', () => wiki.searchWith());
  const nextDay = () => { clock += 25 * 3_600_000; };
  const settle = () => new Promise((done) => setTimeout(done, 20));
  const ask = async (only?: unknown) => { await search('p4', only); await settle(); return seen.at(-1); };

  assert.equal(await ask(), '-', 'site unreachable');
  index = ['material', 'ship', '../x', 7, 'item'];
  nextDay();
  assert.equal(await ask(), '-', 'not loaded yet: the search does not wait');
  assert.equal(await ask(), 'item,material', 'only known kinds');
  assert.equal(await ask({ kind: 'armour', page: 2 }), 'item,material', 'one kind in pages sends the same');
  index = 'down';
  nextDay();
  assert.equal(await ask(), 'item,material');
  assert.equal(await ask(), 'item,material', 'a failed daily read keeps the last good list');
  index = 'slow';
  nextDay();
  assert.equal(await ask(), 'item,material', 'a slow index holds nothing up');
  release!();
  await settle();
  assert.equal(await ask(), '-', 'the site no longer names any');
  index = 'nonsense';
  nextDay();
  await ask();
  assert.equal(await ask(), '-', 'not a list');
});
