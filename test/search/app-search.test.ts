import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { safeSitePath, sectionOfUrl } from '../../shared/main-view';
import { siteSearch } from '../../electron/modules/search-request';
import { allResultsPath } from '../../src/main-window/useSearch';

const examples: Record<string, any> = JSON.parse(readFileSync('test/search/examples.json', 'utf8'));
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test('every page in the examples opens in the app, and wiki pages light the Wiki tab', () => {
  const rows = Object.values(examples).flatMap((a) => a.results);
  assert.ok(rows.length > 10);
  for (const r of rows) {
    assert.equal(safeSitePath(r.page), r.page, r.page);
    if (r.group === 'wiki' && r.kind !== 'mission') assert.equal(sectionOfUrl('https://voidlog.gg' + r.page), r.page.startsWith('/map') ? 'map' : 'wiki', r.page);
  }
  assert.equal(safeSitePath(allResultsPath(' a&b ', 'ship')), '/search?q=a%26b&kind=ship');
});

test('the request: the new address, 24 rows and 5 of a kind, no sign-in', async () => {
  const seen: Array<[string, RequestInit]> = [];
  const search = siteSearch((async (url: string, init: RequestInit) => (seen.push([url, init]), reply({ v: 1 }))) as typeof fetch, () => 'https://api.test');
  assert.deepEqual(await search('  p4 ar  '), { success: true, data: { v: 1 } });
  assert.equal(seen[0][0], 'https://api.test/api/search/all?q=p4+ar&limit=24&per=5');
  assert.equal(seen[0][1].headers, undefined);
  assert.ok(seen[0][1].signal, 'it ends by itself');
  await search('x');
  assert.equal(seen.length, 1, 'one letter asks nothing');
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
