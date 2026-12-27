/** The painted buildings of a settlement planet (tiles-run.ts): the checks, the order, and what a view gets while it builds. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { stationBuilder } from '../../electron/modules/station-build';
import { planetOf, readBundle, type Paint } from '../../electron/modules/station-paint';
import { inTheWay, gameRuns } from '../../electron/modules/local3d-errors';
import { afterGear, complete, linkTree, nextBatch, paintOrder, paintType, READ_LIMIT, readAlone, readsAhead, sideBySide, typeOf, unlikeSites, unlikeType } from '../../electron/modules/tiles-run';

const site = (id: number, ...types: string[]) => ({ id, tiles: types.map((t) => [`tile_ht_a_${t}`, []] as [string, unknown]) });
const sites = [site(1, 'depot', 'pad', 'depot'), site(2, 'wall'), site(3, 'pad', 'wall', 'tower')];

test('a type is named without the common start; a name without it stays', () => {
  assert.equal(typeOf('TILE_HT_A_Depot_040m_001'), 'depot_040m_001');
  assert.equal(typeOf('tile_org_a_creature_001'), 'tile_org_a_creature_001');
});

test('the places have to come to exactly the numbers of the entry', () => {
  assert.equal(unlikeSites(sites, { types: 4, sites: 3, placements: 7 }), null);
  assert.match(unlikeSites(sites, { placements: 8 })!, /7 placements, expected 8/);
  assert.match(unlikeSites([], undefined)!, /no buildings/);
  // one left out by name: one place less, its types and placements need not all be there
  assert.equal(unlikeSites(sites.slice(0, 2), { types: 4, sites: 3, placements: 7 }, 1), null);
  assert.match(unlikeSites(sites.slice(0, 1), { types: 4, sites: 3, placements: 7 }, 1)!, /1 sites, expected 2/);
  assert.match(unlikeSites(sites.slice(0, 2), { types: 4, sites: 3, placements: 3 }, 1)!, /4 placements, expected 3/);
});

test('a type without its materials does not count', () => {
  const triangles = { near: 1, mid: 1, far: 1 };
  assert.equal(unlikeType({ gameFiles: 44, triangles }), null);
  assert.match(unlikeType({ gameFiles: 0, triangles })!, /no material/);
  assert.match(unlikeType({ gameFiles: 1, triangles: { ...triangles, far: 0 } })!, /far/);
});

test('whole settlements are painted first, and only those are listed', () => {
  assert.deepEqual(paintOrder(sites, new Set(['depot', 'pad', 'wall', 'tower'])), ['wall', 'depot', 'pad', 'tower']);
  assert.deepEqual(complete(sites, new Set(['wall', 'depot', 'pad'])), ['1', '2']);
  // the settlement that is needed goes first, however many types it has
  assert.deepEqual(paintOrder(sites, new Set(['depot', 'pad', 'wall', 'tower']), ['3']), ['pad', 'wall', 'tower', 'depot']);
});

test('batches are sized from what the ones before took, and read ahead only when both fit', () => {
  assert.deepEqual(nextBatch(0, 0, 0, 0), { types: 2, ahead: false });
  assert.deepEqual(nextBatch(100e6, 2, 100e6, 2), { types: 7, ahead: true });
  // heavy types: one batch at a time
  const heavy = nextBatch(600e6, 2, 600e6, 2);
  assert.equal(heavy.types, 1);
  assert.equal(heavy.ahead, false);
  assert.ok(nextBatch(10e6, 8, 10e6, 8).types <= 16);
  // 400 MB lie there and 7 more types of 50 MB would be over the limit: not read ahead
  assert.deepEqual(nextBatch(400e6, 8, 400e6, 8), { types: 7, ahead: false });
  assert.ok(READ_LIMIT < 750e6);
});

test('the buildings are an entry of their own, which needs no recipe; an unknown part is not built', () => {
  assert.equal(planetOf({ system: 'nyx', body: 'nyx1', part: 'tiles', expect: { types: 74 } })?.part, 'tiles');
  assert.equal(planetOf({ system: 'nyx', body: 'nyx1', part: 'rings', recipe: {} }), null);
  assert.equal(planetOf({ system: 'nyx', body: '../x', part: 'tiles' }), null);
  const bundle = (name: string) => JSON.stringify({ v: 1, files: {}, planetPaint: { [name]: {} } });
  assert.ok(readBundle(bundle('tile_org_a_creature_001.json')));
  assert.equal(readBundle(bundle('../out.json')), null);
});

test('what is already there of a build is listed and served while it goes on; waiting places start nothing', async () => {
  const root = path.join(os.tmpdir(), `vl-tiles-${process.pid}`);
  const file = 'town.tile-depot_040m_001.near.bin.0123456789ab.bin';
  const paint: Paint = { dir: '/paint', off: () => false, stations: new Map([['town', { sum: 'a', planet: { system: 'nyx', body: 'nyx1', part: 'tiles', recipe: {} } }]]) };
  let there = false;
  let finish = () => {};
  let started = 0;
  const stations = stationBuilder({
    root,
    paint: async () => paint,
    runner: {
      ready: async () => there,
      same: async () => true,
      close: async () => {},
      build: async (_id, _paint, out, _signal, _step, part) => {
        started++;
        await fs.mkdir(out, { recursive: true });
        await fs.writeFile(path.join(out, file), 'walls');
        part!({ 'tile-depot_040m_001.near.bin': { file, bytes: 5 } });
        await new Promise<void>((done) => (finish = done));
        return { files: { 'tile-depot_040m_001.near.bin': { file, bytes: 5 } }, reads: [] };
      },
    },
    waits: () => null,
    gearFirst: () => false,
    game: async () => 'g1',
    everything: true,
    changed: () => {},
    warn: () => {},
  });
  const sleep = () => new Promise((done) => setTimeout(done, 60));
  assert.equal((await stations.station('town')).state, 'waiting');
  assert.equal(started, 0);
  there = true;
  await stations.station('town');
  await sleep();
  const during = await stations.station('town');
  assert.equal(during.state, 'building');
  assert.equal(during.files?.['tile-depot_040m_001.near.bin']?.file, file);
  assert.equal((await stations.file(file))?.toString(), 'walls');
  finish();
  await sleep();
  assert.equal((await stations.station('town')).state, 'ready');
  assert.equal((await stations.file(file))?.toString(), 'walls');
  await stations.dispose();
  await fs.rm(root, { recursive: true, force: true });
});

test('a reading waits for the gear pieces in work, however long, and stops when told to', async () => {
  let looks = 0;
  await afterGear(() => ++looks < 30, new AbortController().signal, 1);
  assert.equal(looks, 30);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 5);
  await assert.rejects(afterGear(() => true, stop.signal, 1));
  await afterGear(undefined, new AbortController().signal);
});

test('between two readings gear has its turn: owed gear is built before the game files are read again', async () => {
  const seen: string[] = [];
  let owed = 3;
  const d = {
    signal: new AbortController().signal,
    gearOwed: async () => (owed > 0 ? (seen.push('gear'), owed--, true) : false),
    gearApart: (on: boolean) => void seen.push(on ? 'hold' : 'free'),
  };
  await readAlone(d, async () => void seen.push('read'), 1000, 1);
  owed = 1;
  await readAlone(d, async () => void seen.push('read'), 1000, 1);
  assert.deepEqual(seen, ['gear', 'gear', 'gear', 'hold', 'read', 'free', 'gear', 'hold', 'read', 'free']);
});

test('a reading that crashes or hangs gives gear back', async () => {
  const held: boolean[] = [];
  const d = { signal: new AbortController().signal, gearApart: (on: boolean) => void held.push(on) };
  await assert.rejects(readAlone(d, async () => Promise.reject(Error('helper ended with 134')), 1000, 1), /134/);
  assert.deepEqual(held, [true, false]);
  let told = false;
  await assert.rejects(
    readAlone(d, (late) => new Promise((_, _no) => late.addEventListener('abort', () => (told = true))), 10, 1),
    /helper ended: the reading did not finish/,
  );
  assert.equal(told, true, 'the helper that hangs is ended');
  assert.deepEqual(held, [true, false, true, false]);
});

test('the reading and a painter run at once only where the memory planned holds the largest of both', () => {
  assert.equal(readsAhead(2048), false, 'under 8 GB free');
  assert.equal(readsAhead(2500), false);
  assert.equal(readsAhead(3072), true);
  assert.equal(readsAhead(4096), true);
});

test('on a full disk no new type is begun, what runs finishes, and the build waits for room', async () => {
  const begun: string[] = [];
  const ended: string[] = [];
  let short = false;
  const run = sideBySide(['a', 'b', 'c', 'd'], 2, async (name) => {
    begun.push(name);
    await new Promise((done) => setTimeout(done, name === 'a' ? 5 : 20));
    if (name === 'a') short = true;
    ended.push(name);
  }, new AbortController().signal, () => short);
  const said = await run.then(() => '', (e: Error) => e.message);
  assert.equal(inTheWay(said), 'disk');
  assert.deepEqual(begun, ['a', 'b']);
  assert.deepEqual(ended, ['a', 'b']);
});

test('one painter that throws ends the others, and every one has ended before it is said', async () => {
  let ended = 0;
  const run = sideBySide(['a', 'b'], 2, async (name, signal) => {
    if (name === 'a') throw Error('helper stopped: game running');
    await new Promise<void>((done) => signal.addEventListener('abort', () => done()));
    ended++;
  }, new AbortController().signal, () => false);
  await assert.rejects(run, /game running/);
  assert.equal(ended, 1);
});

test('a painter that saw the game is the game running, not a type that failed', { skip: process.platform === 'win32' }, async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-painter-'));
  const program = path.join(dir, 'painter.sh');
  await fs.writeFile(program, '#!/bin/sh\nexit 10\n', { mode: 0o755 });
  const said = await paintType(program, [], new AbortController().signal).then(() => '', (e: Error) => e.message);
  assert.equal(gameRuns(said), true, said);
  await fs.rm(dir, { recursive: true, force: true });
});

test('the types to put together are the painted files under another name, not a second copy', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-link-'));
  await fs.mkdir(path.join(dir, 'painted', 'a'), { recursive: true });
  await fs.writeFile(path.join(dir, 'painted', 'publish.json'), '{}');
  await fs.writeFile(path.join(dir, 'painted', 'a', 'near.bin'), 'abc');
  await linkTree(path.join(dir, 'painted'), path.join(dir, 'together'));
  const [from, to] = await Promise.all(['painted', 'together'].map((n) => fs.stat(path.join(dir, n, 'a', 'near.bin'))));
  assert.equal(from.ino, to.ino);
  await fs.rm(path.join(dir, 'together'), { recursive: true });
  assert.equal(await fs.readFile(path.join(dir, 'painted', 'a', 'near.bin'), 'utf8'), 'abc');
  await fs.rm(dir, { recursive: true, force: true });
});
