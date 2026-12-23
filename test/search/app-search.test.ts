import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeSitePath, sectionOfUrl } from '../../shared/main-view';
import { siteSearch } from '../../electron/modules/search-request';
import { useSearch } from '../../src/main-window/useSearch';
import { columnCount, hasMore, layout, pageCount, step, walkOrder } from '../../src/main-window/searchLayout';
import { readAnswer } from '../../shared/search/searchCore';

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
  assert.deepEqual([step(0, 1, 3), step(2, 1, 3), step(0, -1, 3), step(0, 1, 0)], [1, 0, 2, 0]);
  assert.equal(pageCount({ total: 22, more: false }, 1, 22, 24), 1);
  assert.equal(pageCount({ total: 25, more: false }, 1, 24, 24), 2);
  assert.equal(pageCount({ total: 50, more: true }, 3, 24, 24), 4, 'more than the total says: a full page has a next one');
  assert.equal(pageCount(undefined, 1, 0, 24), 1);
});

test('Enter waits for the answer to what is typed; a filter asks for one kind; typing again drops it', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked: unknown[][] = [], opened: string[] = [];
  const pending: Array<(v: unknown) => void> = [];
  (globalThis as any).window = { logMonitorApi: { invoke: (_c: string, ...args: unknown[]) => (asked.push(args), new Promise((r) => pending.push(r))) } };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  const s = useSearch((p) => opened.push(p));
  const key = (k: string) => s.key({ key: k, preventDefault() {} } as KeyboardEvent);
  const answer = async () => { t.mock.timers.tick(300); pending.shift()!({ success: true, data: all() }); await new Promise((r) => setImmediate(r)); };
  const type = (q: string) => { s.query.value = q; s.input(); };

  type('hurs');
  await answer();
  assert.equal(s.picked.value, 0, 'the first row is picked at once');
  key('ArrowDown');
  assert.equal(s.picked.value, 1);
  s.show('armour', 2);
  await answer();
  assert.deepEqual(asked.at(-1), ['hurs', { kind: 'armour', page: 2 }]);
  assert.equal(s.kinds.value.length, all().kinds.length, 'the filter row keeps its numbers');
  type('hurston');
  assert.equal(s.kind.value, null);
  key('Enter');
  assert.deepEqual(opened, [], 'not a row of the older text');
  await answer();
  assert.deepEqual(asked.at(-1), ['hurston', undefined]);
  assert.deepEqual(opened, ['/location/example-hurston']);
  assert.equal(s.query.value, '');

  type('hurston');
  key('Enter');
  type('hurston x');
  await answer();
  assert.equal(opened.length, 1, 'typing on takes the Enter back');
  key('Escape');
  assert.equal(s.open.value, false);
});

test('Enter right after a new text opens its row, never one of the older search', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const opened: string[] = [], pending: Array<(v: unknown) => void> = [];
  (globalThis as any).window = { logMonitorApi: { invoke: () => new Promise((r) => pending.push(r)) } };
  Object.defineProperty(globalThis, 'navigator', { value: { onLine: true }, configurable: true });
  const s = useSearch((p) => opened.push(p));
  const named = (start: string) => examples[Object.keys(examples).find((k) => k.startsWith(start))!];
  const type = (q: string) => { s.query.value = q; s.input(); };
  const answer = async (data: unknown) => { t.mock.timers.tick(300); pending.shift()!({ success: true, data }); await new Promise((r) => setImmediate(r)); };
  type('gladius');
  await answer({ ...named('typo'), similar: false });
  type('p4');
  s.key({ key: 'Enter' } as KeyboardEvent);
  assert.deepEqual(opened, []);
  await answer(named('suggest'));
  assert.equal(opened.length, 1);
  assert.match(opened[0], /behr_rifle/);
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
