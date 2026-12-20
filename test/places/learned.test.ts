import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getPlace, resolvePlace } from '../../shared/places';
import { applyLearnedPlaces, learnedAsPlaces, type LearnedPlacesView } from '../../shared/places/learned';
import { createLearnedLoader } from '../../shared/places/learned-loader';
import { placeLabel } from '../../shared/place-label';

const view: LearnedPlacesView = {
  places: [
    { id: 'rmb-zarf', name: 'RMB-ZARF', kind: 'asteroid base', system: 'pyro', parent: null, source: 'game data' },
    { id: 'nowhere-base', name: 'Nowhere Base', kind: 'outpost', system: 'unknown-system', parent: null },
  ],
  names: { abminepyroregionamed012: 'rmb-zarf', lorville: 'rmb-zarf', abminestanton4med006: 'lorville' },
};

test('learned places become unplaced places of ours, only in systems we list', () => {
  const list = learnedAsPlaces(view);
  assert.deepEqual(list.map((p) => [p.id, p.kind, p.system, p.parent, p.unplaced, p.designation]), [['rmb-zarf', 'outpost', 'pyro', 'pyro', true, 'Asteroid base']]);
  assert.deepEqual(learnedAsPlaces(null), []);
  assert.deepEqual(learnedAsPlaces({ places: 'x' } as never), []);
});

test('after applying, game names resolve to the learned place, and nothing known changes', () => {
  assert.equal(resolvePlace('RMB-ZARF'), null);
  applyLearnedPlaces(view);
  applyLearnedPlaces('garbage');
  applyLearnedPlaces({ places: [{ id: 1 }], names: { x: 5 } });
  assert.equal(getPlace('rmb-zarf')?.name, 'RMB-ZARF');
  assert.equal(resolvePlace('ab_mine_pyro_regiona_med_012')?.place.id, 'rmb-zarf');
  assert.equal(resolvePlace('RMB-ZARF')?.place.id, 'rmb-zarf');
  assert.equal(resolvePlace('Lorville')?.place.id, 'lorville'); // a known name keeps its meaning
  assert.equal(resolvePlace('ab_mine_stanton4_med_006')?.place.id, 'lorville'); // a learned name of a known place
  assert.equal(placeLabel('ab_mine_pyro_regiona_med_012')?.text, 'RMB-ZARF, Pyro');
  assert.equal(getPlace('nowhere-base'), null);
});

type Res = { status: number; ok: boolean; headers: { get(n: string): string | null }; json(): Promise<unknown> };
const res = (status: number, body: unknown = null, etag: string | null = null): Res =>
  ({ status, ok: status >= 200 && status < 300, headers: { get: (n) => (n.toLowerCase() === 'etag' ? etag : null) }, json: async () => body });

test('the loader starts from the saved copy, revalidates with the ETag, and keeps its copy on failure', async () => {
  let saved: string | null = JSON.stringify({ etag: 'W/"1"', view: { places: [], names: { a: 'lorville' } } });
  const applied: LearnedPlacesView[] = [];
  const sent: Array<Record<string, string>> = [];
  const modes: string[] = [];
  const answers: Array<Res | Error> = [res(304), res(200, view, 'W/"2"'), res(500), new Error('offline'), res(200, { nope: true }), res(304)];
  const loader = createLearnedLoader({
    url: 'https://api.example/api/places/learned',
    fetch: async (_url, init) => { sent.push(init.headers); modes.push(init.cache); const a = answers.shift()!; if (a instanceof Error) throw a; return a; },
    read: async () => saved,
    write: async (t) => { saved = t; },
    apply: (v) => applied.push(v),
  });
  assert.equal(loader.current(), null);
  await loader.loadSaved();
  assert.deepEqual(loader.current()?.names, { a: 'lorville' });
  assert.equal(await loader.refresh(), 'same');
  assert.equal(sent[0]['If-None-Match'], 'W/"1"');
  assert.equal(await loader.refresh(), 'new');
  assert.equal(loader.current()?.places.length, 2);
  assert.equal(JSON.parse(saved!).etag, 'W/"2"');
  assert.equal(await loader.refresh(), 'failed');
  assert.equal(await loader.refresh(), 'failed');
  assert.equal(await loader.refresh(), 'failed'); // not a learned-places answer
  assert.equal(loader.current()?.places.length, 2);
  assert.equal(await loader.refresh(), 'same');
  assert.equal(sent.at(-1)!['If-None-Match'], 'W/"2"');
  assert.equal(applied.length, 2);
  assert.ok(modes.every((m) => m === 'force-cache')); // else Node's fetch adds Cache-Control: no-cache and never gets a 304
});

test("Node's fetch keeps our If-None-Match conditional only with cache: 'force-cache'", async () => {
  const http = await import('node:http');
  const seen: Array<string | undefined> = [];
  const server = http.createServer((q, r) => { seen.push(q.headers['cache-control']); r.writeHead(q.headers['if-none-match'] === 'W/"1"' && !q.headers['cache-control'] ? 304 : 200).end(); });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/`;
  const plain = await fetch(url, { headers: { 'If-None-Match': 'W/"1"' } });
  const forced = await fetch(url, { headers: { 'If-None-Match': 'W/"1"' }, cache: 'force-cache' });
  server.close();
  assert.deepEqual([plain.status, forced.status], [200, 304]);
  assert.deepEqual(seen, ['no-cache', undefined]);
});

test('a broken saved file starts empty', async () => {
  const loader = createLearnedLoader({ url: 'x', fetch: async () => res(500), read: async () => '{not json', write: async () => undefined, apply: () => assert.fail('nothing to apply') });
  await loader.loadSaved();
  assert.equal(loader.current(), null);
});
