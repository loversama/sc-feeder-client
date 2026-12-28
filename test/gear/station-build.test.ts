/** The station builder's queue (station-build.ts) and our paint files (station-paint.ts), with a made-up runner. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { stationBuilder, type StationRunner, type StationState } from '../../electron/modules/station-build';
import { helperMB, stepShare, unlike } from '../../electron/modules/station-run';
import { exportStation, glbHeader, inFrame, lampRows, readsByLine, sound } from '../../helper/local3d/bake/station-export.mjs';
import { PAUSES_MS } from '../../electron/modules/local3d-errors';
import { loadPaint, readBundle, sourceOf, type Paint } from '../../electron/modules/station-paint';
import type { Local3dWait } from '../../shared/local3d';

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/**
 * At least `ms`, and then until no file work is left: on a busy PC the builder's reads and writes outlast any fixed
 * pause.
 */
const sleep = async (ms = 30) => {
  await pause(ms);
  for (let quiet = 0; quiet < 3; ) {
    await pause(2);
    quiet = process.getActiveResourcesInfo().some((r) => r.startsWith('FSReq')) ? 0 : quiet + 1;
  }
};
/** For a slow PC: the next build starts after files were cleared. */
const until = async (is: () => boolean) => {
  for (let i = 0; i < 300 && !is(); i++) await sleep(10);
  assert.ok(is());
};
const folder = () => path.join(os.tmpdir(), `vl-station-${process.pid}-${Math.random().toString(36).slice(2)}`);
const FILE = (id: string) => `${id}.far.0123456789ab.bin`;

const paintOf = (sums: Record<string, string>, off: string[] = []): Paint => ({
  off: (id) => off.includes(id),
  dir: '/paint',
  stations: new Map(Object.entries(sums).map(([id, sum]) => [id, { source: { container: `${id}.socpak` }, sum }])),
});

function rig(change: { root?: string; everything?: boolean; sums?: Record<string, string>; order?: { of: (id: string) => number; gear: () => number }; version?: string } = {}) {
  const root = change.root ?? folder();
  const log = { built: [] as string[], same: 0, closed: 0, held: [] as boolean[], told: [] as StationState[], warned: [] as string[] };
  const world = { waits: null as Local3dWait | null, gear: false, game: 'g1', sums: change.sums ?? { alpha: 'p1', beta: 'p1' }, same: true, fail: '', why: 'no meshes', off: [] as string[] };
  let finish: (() => void) | null = null;
  let die: ((why: string) => void) | null = null;
  const clock = { at: 0, stopped: 0, held: 0 };
  const runner: StationRunner = {
    build: (id, _paint, out, signal) =>
      new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          finish = die = null;
          reject(Error('helper ended'));
        });
        die = (why) => {
          finish = die = null;
          reject(Error(why));
        };
        finish = () => {
          finish = die = null;
          if (world.fail === id) return reject(Error(world.why));
          void fs.mkdir(out, { recursive: true }).then(() => fs.writeFile(path.join(out, FILE(id)), id)).then(() => {
            log.built.push(id);
            resolve({ files: { far: { file: FILE(id), bytes: id.length } }, reads: [['a.cgf', 1]] });
          });
        };
      }),
    same: async () => (log.same++, world.same),
    close: async () => void log.closed++,
  };
  const stations = stationBuilder({
    root,
    paint: async () => paintOf(world.sums, world.off),
    runner,
    waits: () => world.waits,
    gearFirst: () => world.gear,
    order: change.order,
    holdGear: (on) => log.held.push(on),
    game: async () => world.game,
    everything: change.everything ?? false,
    version: change.version,
    changed: (s) => log.told.push(s),
    warn: (m) => log.warned.push(m),
    watchMs: 10,
    now: () => clock.at,
    stopped: () => void clock.stopped++,
    held: () => void clock.held++,
  });
  return { root, stations, log, world, clock, die: async (why: string) => (die?.(why), sleep()), step: async () => (await until(() => !!finish), finish!(), sleep()), building: () => !!finish };
}

test('a station looked at is built once, told and served; own gear comes before it', async () => {
  const r = rig();
  r.world.gear = true;
  assert.equal((await r.stations.station('alpha')).state, 'waiting');
  assert.equal(r.building(), false);
  r.world.gear = false;
  r.stations.tick();
  await until(() => r.building());
  assert.deepEqual(r.log.held, [true]);
  await r.step();
  await until(() => r.log.held.length === 2);
  const ready = await r.stations.station('alpha');
  assert.equal(ready.state, 'ready');
  assert.equal(String(await r.stations.file(ready.files!.far.file)), 'alpha');
  assert.equal(await r.stations.file('../index.json'), null);
  assert.equal(r.building(), false);
  assert.deepEqual(r.log.built, ['alpha']);
  assert.equal((await r.stations.station('no-such')).state, 'unavailable');
});

test('a place with no position or a squashed axis is left out', () => {
  const at = (x: number | null, turn = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) => turn.map((row, i) => [...row, i ? 5 : x]);
  assert.equal(sound(at(1000)), true);
  assert.equal(sound(at(null)), false);
  assert.equal(sound(at(1087, [[325, 0, 0], [0, 0, 0], [0, 0, 0]])), false);
  assert.equal(sound(at(0, [[-0.01, 0, 0], [0, 0.01, 0], [0, 0, 0.01]])), true);
});

test('the one looked at goes first, then the rest; the game stops it and it goes on afterwards', async () => {
  const r = rig({ everything: true, sums: { alpha: 'p1', beta: 'p1', gamma: 'p1' } });
  await r.stations.station('gamma');
  await until(() => r.building());
  r.world.waits = 'game';
  // given up only when its hold on the gear list ends
  await until(() => r.log.held.at(-1) === false);
  assert.deepEqual(r.log.built, []);
  r.world.waits = null;
  r.stations.tick();
  await sleep();
  await r.step();
  await r.step();
  await r.step();
  await until(() => r.log.built.length === 3);
  await sleep();
  assert.deepEqual(r.log.built, ['gamma', 'alpha', 'beta']);
  assert.deepEqual(await r.stations.progress(), { done: 3, total: 3, current: '' });
});

test('after a restart nothing is built twice; a game update rebuilds only what changed, new paint always', async () => {
  const first = rig();
  await first.stations.station('alpha');
  await sleep();
  await first.step();
  await until(() => first.log.told.some((s) => s.state === 'ready'));
  await first.stations.dispose();

  const again = rig({ root: first.root });
  assert.equal((await again.stations.station('alpha')).state, 'ready');
  assert.equal(again.building(), false);

  again.world.game = 'g2';
  again.stations.tick();
  await until(() => again.log.same === 1);
  await sleep();
  assert.equal(again.building(), false);

  again.world.game = 'g3';
  again.world.same = false;
  again.stations.tick();
  await until(again.building);
  assert.equal((await again.stations.station('alpha')).state, 'ready', 'the old one is shown meanwhile');
  await again.step();

  await until(() => again.log.built.length === 1);
  await sleep();
  again.world.sums = { alpha: 'p2', beta: 'p1' };
  again.stations.tick();
  await until(again.building);
  const before = again.log.built.length;
  await again.step();
  await until(() => again.log.built.length > before);
  await sleep();
  again.stations.tick();
  await sleep();
  assert.deepEqual(again.log.built.slice(before), ['alpha'], 'only the station whose paint changed');
  assert.equal(again.building(), false);
  await again.stations.dispose();
});

test('the helper seeing the game first is no crash: it waits, then carries on by itself', async () => {
  const r = rig();
  await r.stations.station('alpha');
  // far more than the three crashes that are allowed: the app has not seen the game yet
  for (let i = 0; i < 6; i++) {
    await until(r.building);
    await r.die(i % 2 ? 'helper stopped: archive changed' : 'helper stopped: game running');
    assert.equal(r.building(), false);
    r.stations.tick();
    await sleep();
    assert.equal(r.building(), false, 'not started again at once');
    r.clock.at += 30_001;
    r.stations.tick();
    await until(r.building);
  }
  assert.equal(r.stations.gaveUp(), false);
  await r.step();
  await until(() => r.log.told.some((s) => s.state === 'ready'));
  assert.equal((await r.stations.station('alpha')).state, 'ready');
  assert.equal(r.clock.stopped, 0);
  await r.stations.dispose();
});

test('stations still to build say why they wait, from the moment they stop until they carry on', async () => {
  const r = rig({ everything: true });
  r.stations.tick();
  await until(r.building);
  assert.equal(await r.stations.waiting(), null, 'nothing holds them');
  r.world.waits = 'game';
  await until(() => r.clock.held === 1);
  assert.equal(await r.stations.waiting(), 'game');
  r.world.waits = null;
  r.stations.tick();
  await until(r.building);
  assert.equal(await r.stations.waiting(), null);
  // the helper sees the game before the app does
  await r.die('helper stopped: game running');
  await until(() => r.clock.held === 2);
  assert.equal(await r.stations.waiting(), 'game');
  r.clock.at += 30_001;
  r.stations.tick();
  await r.step();
  await r.step();
  await until(() => r.log.built.length === 2);
  await sleep();
  r.world.waits = 'game';
  assert.equal(await r.stations.waiting(), null, 'nothing is left to wait with');
  await r.stations.dispose();
});

test('three real crashes: said once, nothing more until Try again', async () => {
  const r = rig();
  await r.stations.station('alpha');
  for (let i = 0; i < 3; i++) {
    await until(r.building);
    await r.die('helper ended with 3221226505');
  }
  await until(() => r.stations.gaveUp());
  assert.equal(r.clock.stopped, 1);
  r.clock.at += 3_600_000;
  r.stations.tick();
  await sleep();
  assert.equal(r.building(), false);
  r.stations.retry();
  await until(r.building);
  assert.equal(r.stations.gaveUp(), false);
  await r.step();
  await until(() => r.log.told.some((s) => s.state === 'ready'));
  assert.equal((await r.stations.station('alpha')).state, 'ready');
  await r.stations.dispose();
});

test('too little room lets the station in work finish, and the next one waits for room', async () => {
  const r = rig({ everything: true });
  r.stations.tick();
  await until(r.building);
  r.world.waits = 'disk';
  // several rounds of the watch that ends a build for the other reasons
  await sleep(80);
  assert.equal(r.building(), true);
  await r.step();
  await until(() => r.log.built.length === 1);
  r.stations.tick();
  await sleep();
  assert.equal(r.building(), false);
  r.world.waits = null;
  r.stations.tick();
  await until(r.building);
  await r.stations.dispose();
});

test('one that cannot be built is not tried again until something changes', async () => {
  const r = rig();
  r.world.fail = 'alpha';
  await r.stations.station('alpha');
  await r.step();
  await until(() => r.log.warned.length === 1);
  await sleep();
  assert.equal((await r.stations.station('alpha')).state, 'unavailable');
  assert.equal(r.building(), false);
  assert.equal(r.log.warned.length, 1);
  r.world.game = 'g2';
  assert.equal((await r.stations.station('alpha')).state, 'building');
  await r.stations.dispose();
});

const CAUSES = { 'a full disk': 'ENOSPC: no space left on device', 'a locked archive': 'os error 32: being used by another process', 'a blocked helper': 'spawn EPERM', 'no memory': 'os error 14: out of memory' };
for (const [cause, why] of Object.entries(CAUSES))
  test(`${cause} fails no station: longer pauses, said after three, at once on Try again, forgotten by a restart`, async () => {
    const r = rig();
    await r.stations.station('alpha');
    for (const [i, pause] of PAUSES_MS.slice(0, 3).entries()) {
      await until(() => r.building());
      await r.die(why);
      await until(() => r.log.warned.length === i + 1);
      r.clock.at += pause - 1;
      r.stations.tick();
      await sleep();
      assert.equal(r.building(), false, 'still held back');
      r.clock.at += 1;
      r.stations.tick();
    }
    // by itself again, though the page has been offering Try again
    await until(() => r.building());
    assert.equal(r.stations.gaveUp(), true);
    assert.equal(r.clock.stopped, 1);
    await r.die(why);
    await until(() => r.log.warned.length === 4);
    r.stations.retry();
    await until(() => r.building());
    assert.equal(r.stations.gaveUp(), false);
    await r.die(why);
    await until(() => r.log.warned.length === 5);
    await r.stations.dispose();

    const again = rig({ root: r.root });
    assert.equal((await again.stations.station('alpha')).state, 'building');
    await again.step();
    await until(() => again.log.built.length === 1);
    await again.stations.dispose();
  });

test('a game session ends what went wrong before it', async () => {
  const r = rig();
  await r.stations.station('alpha');
  for (let i = 0; i < 3; i++) {
    await until(() => r.building());
    await r.die('helper ended');
    r.stations.tick();
  }
  await until(() => r.stations.gaveUp());
  r.world.waits = 'game';
  r.stations.tick();
  await until(() => !r.stations.gaveUp());
  r.world.waits = null;
  r.stations.tick();
  await r.step();
  await until(() => r.log.built.length === 1);
  await r.stations.dispose();
});

const PAINT = {
  'family-stanton.json': { family: 'stanton' },
  'alpha.json': { family: 'stanton', source: { container: 'rs_ext_alpha.socpak' } },
  'city.json': { family: 'stanton', source: { container: 'loc/flagship/city' } },
};

// The painter passes a paint file's numbers into its files as they are written. The app writes the file anew, so a
// `1.0` of the website's file is a `1` in what it paints: to compare a result byte for byte, paint from these files.
test('paint files reach the painter as the app writes them, not as the website keeps them', async () => {
  const dir = folder();
  const text = '{"v":1,"files":{"family-stanton.json":{"family":"stanton","light":{"exposure":1.0}},"alpha.json":{"family":"stanton","source":{"container":"a.socpak"},"nameOutside":1.60}}}';
  const paint = (await loadPaint(dir, async () => text, () => {}))!;
  const written = (name: string) => fs.readFile(path.join(paint.dir, 'data', 'paint', name), 'utf8');
  assert.equal(await written('family-stanton.json'), '{"family":"stanton","light":{"exposure":1}}');
  assert.equal(await written('alpha.json'), '{"family":"stanton","source":{"container":"a.socpak"},"nameOutside":1.6}');
});

test('paint files: only our own plain names, kept for a start without a connection', async () => {
  const dir = folder();
  const text = JSON.stringify({ v: 1, files: PAINT });
  const paint = (await loadPaint(dir, async () => text, () => {}))!;
  assert.deepEqual([...paint.stations.keys()], ['alpha']);
  assert.ok(await fs.stat(path.join(paint.dir, 'data', 'paint', 'family-stanton.json')));
  const offline = (await loadPaint(dir, async () => Promise.reject(Error('offline')), () => {}))!;
  assert.equal(offline.stations.get('alpha')!.sum, paint.stations.get('alpha')!.sum);
  assert.equal(readBundle(JSON.stringify({ v: 1, files: { '../evil.json': {} } })), null);
  assert.equal(readBundle('<html>'), null);
  assert.equal(sourceOf({ source: { container: '..\\x.socpak' } }), null);
  assert.equal(sourceOf({ source: { container: 'a.socpak', outside: '(' } }), null);
});

test('switched off by the site: nothing is built, what is there stays; Pyro hull and reach are read', async () => {
  const r = rig();
  r.world.off = ['alpha'];
  assert.equal((await r.stations.station('alpha')).state, 'unavailable');
  assert.equal(r.building(), false);
  r.world.off = [];
  await r.stations.station('alpha');
  await sleep();
  await r.step();
  r.world.off = ['alpha'];
  r.world.sums = { alpha: 'p2', beta: 'p1' };
  r.stations.tick();
  await sleep();
  assert.equal(r.building(), false);
  assert.equal((await r.stations.station('alpha')).state, 'ready');

  const dir = folder();
  const all = (await loadPaint(dir, async () => JSON.stringify({ v: 1, off: true, files: PAINT }), () => {}))!;
  assert.equal(all.off('alpha'), true);
  const one = (await loadPaint(dir, async () => JSON.stringify({ v: 1, off: ['beta'], files: PAINT }), () => {}))!;
  assert.deepEqual([one.off('alpha'), one.off('beta')], [false, true]);
  assert.deepEqual(sourceOf({ source: { container: 'a.socpak', hull: 'b.socpak', reach: 3000 } }), { container: 'a.socpak', hull: 'b.socpak', reach: 3000 });
  assert.equal(sourceOf({ source: { container: 'a.socpak', hull: '../b' } }), null);
  assert.deepEqual(sourceOf({ bakedSource: { container: 'a.socpak', rockPictures: true } }), { container: 'a.socpak', rockPictures: true });
  assert.deepEqual(sourceOf({ source: { container: 'a.socpak', rockPictures: 'yes' } }), { container: 'a.socpak' });
});

test('every builder script loads (the app and the helper scripts import them)', () => {
  const folder = 'helper/local3d/bake';
  const scripts = readdirSync(folder).filter((name) => name.endsWith('.mjs'));
  assert.ok(scripts.includes('station-export.mjs'));
  for (const name of scripts) execFileSync(process.execPath, ['--check', path.join(folder, name)], { stdio: 'pipe' });
});

test('no program the app starts opens a window of its own', () => {
  const sources = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? sources(path.join(folder, f.name)) : /\.(ts|mjs|js)$/.test(f.name) ? [path.join(folder, f.name)] : []));
  // station.mjs is a tool for the command line, not part of the app
  const files = [...sources('electron'), ...sources('helper/local3d/bake').filter((f) => !f.endsWith('station.mjs'))];
  const starts = files.flatMap((f) => {
    const text = readFileSync(f, 'utf8');
    return [...text.matchAll(/(?<![.\w])(?:spawn|execFile|exec)(?:Sync)?\(/g)].map((m) => ({ f, call: text.slice(m.index, m.index! + 500).split(/\);|\) =>|=> \{/)[0] }));
  });
  assert.ok(starts.length >= 7, String(starts.length));
  for (const { f, call } of starts) assert.match(call, /windowsHide: true/, `${f}: ${call.slice(0, 80)}`);
});

test('a bundle that cannot be fetched or read keeps the last good one; with none there is nothing, and no error', async () => {
  const dir = folder();
  const warned: string[] = [];
  const bad = [async () => Promise.reject(Error('503')), async () => '<html>not found</html>', async () => '{"v":2}', async () => '{"v":1,"files":{"a.json":'];
  for (const fetchText of bad) assert.equal(await loadPaint(dir, fetchText, (m) => warned.push(m)), null);
  await loadPaint(dir, async () => JSON.stringify({ v: 1, files: PAINT }), () => {});
  for (const fetchText of bad) assert.deepEqual([...(await loadPaint(dir, fetchText, () => {}))!.stations.keys()], ['alpha']);
  assert.equal(warned.length, bad.length);

  const nothing = stationBuilder({
    root: folder(),
    paint: async () => null,
    runner: { build: async () => assert.fail('built without paint'), same: async () => true, close: async () => {} },
    waits: () => null,
    gearFirst: () => false,
    game: async () => 'g1',
    everything: true,
    changed: () => {},
    warn: () => assert.fail('told the player'),
  });
  assert.equal((await nothing.station('alpha')).state, 'unavailable');
  nothing.tick();
  await sleep();
  await nothing.dispose();
});

test('the painter may say how far it is', () => {
  assert.equal(stepShare('{"event":"step","done":2,"total":8}'), 0.25);
  assert.equal(stepShare('{"event":"done","total_ms":5}'), null);
  assert.equal(stepShare('{"event":"step","done":'), null);
});

test('one reading serves the queue and is given back when there is nothing to build or the game runs', async () => {
  const r = rig({ everything: true });
  r.stations.tick();
  await sleep();
  await r.step();
  await sleep();
  assert.equal(r.log.closed, 0, 'kept open between two stations');
  await r.step();
  await sleep();
  assert.deepEqual(r.log.built, ['alpha', 'beta']);
  assert.ok(r.log.closed > 0, 'given back after the last one');

  const g = rig({ everything: true });
  g.stations.tick();
  await sleep();
  g.world.waits = 'game' as Local3dWait;
  await sleep(80);
  g.stations.tick();
  await sleep();
  assert.ok(g.log.closed > 0, 'given back while the game runs');
});

test('a build that is empty or far from the approved one does not count', () => {
  const good = { parts: 5370, radius: 300, covered: 0.21, triangles: { near: 433892, mid: 29916, far: 6688 } };
  const approved = { parts: 5370, radius: 300, covered: 0.21, near: 433892, mid: 29916, far: 6688 };
  assert.equal(unlike(good, approved), null);
  assert.equal(unlike(good), null, 'a paint file without numbers');
  assert.equal(unlike({ ...good, triangles: { near: 90217, mid: 0, far: 0 } }), 'nothing drawn at mid');
  assert.equal(unlike({}), 'nothing drawn at near');
  assert.equal(unlike({ ...good, covered: 0.001 }), 'the picture is almost empty');
  assert.match(unlike({ ...good, triangles: { ...good.triangles, near: 1993600 } }, approved)!, /^near is 1993600/);
  assert.match(unlike({ ...good, parts: 1658 }, approved)!, /^parts is 1658/);
  assert.match(unlike({ ...good, covered: undefined }, approved)!, /^covered is unknown/);
  assert.equal(unlike({ ...good, parts: 4400, radius: 380 }, approved), null, 'within -20 and +30 %');
});

test('two stations in one reading: each lists what it is made from, also the part read for the other', async () => {
  const dir = folder();
  const asked: string[] = [];
  let fresh: string[] = [];
  const helper = {
    send: async (lines: string[]) => {
      if (lines[0] === 'reads') return [{ ok: true, data: fresh.splice(0).map((name) => [name, 1]) }];
      return Promise.all(
        lines.map(async (line) => {
          asked.push(line);
          const [kind, name] = line.split('\t');
          fresh.push(name);
          if (kind === 'station') {
            const at = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
            // both meshes are asked for in one batch by the first station
            const rows = [['alpha', 'data/shared.cgf', at], ...(name.startsWith('alpha') ? [['alpha', 'data/only-alpha.cgf', at]] : [])];
            await fs.mkdir(path.join(dir, 'station'), { recursive: true });
            await fs.writeFile(path.join(dir, 'station', `${name.replace('.socpak', '')}.json`), JSON.stringify({ rows, failed: [] }));
            return { ok: true };
          }
          return { ok: false };
        }),
      );
    },
  };
  const shared = {};
  const read = (container: string) =>
    exportStation({ helper: helper as never, helperDir: dir, cache: path.join(dir, 'cache'), source: { container, outside: 'alpha' }, raw: true, shared });
  const names = (made: { reads?: Array<[string, unknown]> }) => made.reads!.map(([name]) => name);
  const first = names(await read('alpha.socpak'));
  const second = names(await read('beta.socpak'));
  const part = 'data/shared.cgfm';
  assert.ok(first.includes(part) && second.includes(part), `${first} | ${second}`);
  assert.equal(asked.filter((line) => line === `mesh\t${part}`).length, 1);
  assert.ok(!second.includes('alpha.socpak'), 'nothing that is only the other one');
  // a file only the first one uses changes: the second has no record of it and stays
  assert.ok(first.includes('data/only-alpha.cgfm') && !second.includes('data/only-alpha.cgfm'), `${first} | ${second}`);
});

test('a batch\'s files go to the job that carries their name, and to every job when none does', () => {
  const [a, b] = readsByLine(
    ['mesh\tdata/x/hull_lod2.cgfm', 'tex\tobjects/x/plate.tif\t65536'],
    [['Data\\X\\Hull.cgf', 1], ['Data\\Objects\\X\\plate.dds.3', 2], ['data/x/shared.mtl', 3]],
  );
  assert.deepEqual(a.map((r) => r[1]), [1, 3]);
  assert.deepEqual(b.map((r) => r[1]), [2, 3]);
});

test('the helper says what it holds itself; an answer without it counts as nothing', async () => {
  const asked: string[][] = [];
  const says = (ok: boolean, data?: unknown) => ({ send: async (lines: string[]) => (asked.push(lines), [{ ok, data }]) }) as Parameters<typeof helperMB>[0];
  assert.equal(await helperMB(says(true, 512)), 512);
  assert.equal(await helperMB(says(false)), 0);
  assert.deepEqual(asked, [['memory'], ['memory']]);
});

test('the head of a mesh is read without its corners', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'glb-'));
  const text = Buffer.from(JSON.stringify({ accessors: [{ min: [0, 0, 0] }] }).padEnd(48));
  const head = Buffer.alloc(20);
  head.write('glTF');
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + 100, 8);
  head.writeUInt32LE(text.length, 12);
  head.write('JSON', 16);
  const file = path.join(dir, 'a.glb');
  await fs.writeFile(file, Buffer.concat([head, text, Buffer.alloc(100, 1)]));
  assert.deepEqual(glbHeader(file), { accessors: [{ min: [0, 0, 0] }] });
  await fs.rm(dir, { recursive: true });
});

test('one order for gear and places: the best ranked place first, and it waits only for gear that ranks before it', async () => {
  const at = { alpha: 6, beta: 3, gear: 4 };
  const r = rig({ everything: true, order: { of: (id) => at[id as 'alpha' | 'beta'], gear: () => at.gear } });
  r.stations.tick();
  await until(() => r.building() && r.stations.rank() === 3);
  assert.equal(r.stations.rank(), 3, 'the place the player is at, before the party\'s gear');
  await r.step();
  await until(() => r.log.built.length === 1 && r.stations.rank() === 6);
  assert.deepEqual(r.log.built, ['beta']);
  assert.equal(r.building(), false, 'the other place of the system waits for that gear');
  at.gear = 7;
  r.stations.tick();
  await until(r.building);
  await r.step();
  await until(() => r.log.built.length === 2 && r.stations.rank() === Infinity);
  assert.deepEqual(r.log.built, ['beta', 'alpha']);
  assert.deepEqual(r.log.held, [false, false], 'the list of gear is never held: the ranks say who goes');
});

test('a place looked at counts as on screen', async () => {
  const r = rig({ everything: true, order: { of: () => 6, gear: () => 4 } });
  await r.stations.station('beta');
  await sleep();
  assert.equal(r.building(), true);
  assert.equal(r.stations.rank(), 2);
});

test('a station whose paint needs a newer app is tried again by the next app, other failures are not', async () => {
  const r = rig({ version: '1.0.0' });
  r.world.fail = 'alpha';
  r.world.why = 'the painter ended with 1: needs a newer app: tilt';
  await r.stations.station('alpha');
  await r.step();
  await until(() => r.log.warned.length === 1);
  assert.equal((await r.stations.station('alpha')).state, 'unavailable');
  await r.stations.dispose();
  const same = rig({ root: r.root, version: '1.0.0' });
  assert.equal((await same.stations.station('alpha')).state, 'unavailable');
  await same.stations.dispose();
  const next = rig({ root: r.root, version: '1.0.1' });
  assert.notEqual((await next.stations.station('alpha')).state, 'unavailable');
  await next.stations.dispose();
});

test('the game\'s lamps are read only for a paint file that asks: same containers, same reach, none left for the next station', async () => {
  const dir = folder();
  const cache = path.join(dir, 'cache');
  const at = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0]];
  const helper = {
    send: async (lines: string[]) =>
      Promise.all(
        lines.map(async (line) => {
          const [kind, name] = line.split('\t');
          if (lines[0] === 'reads') return { ok: true, data: [] };
          if (kind !== 'station') return { ok: false };
          const lamps = [
            ['alpha', [1.234, -2, 3], [1, 0.123456, 0]],
            ['alpha', [5000, 0, 0], [1, 1, 1]],
            ['interior', [0, 0, 0], [1, 1, 1]],
          ];
          await fs.mkdir(path.join(dir, 'station'), { recursive: true });
          await fs.writeFile(path.join(dir, 'station', `${name.replace('.socpak', '')}.json`), JSON.stringify({ rows: [['alpha', 'data/a.cgf', at], ['alpha', '', at, 'some-class', false], ['alpha', '', at, null, false]], lamps, failed: [] }));
          return { ok: true };
        }),
      ),
  };
  const source = { container: 'alpha.socpak', outside: '^alpha$', reach: 100 };
  const read = (lamps: boolean) => exportStation({ helper: helper as never, helperDir: dir, cache, source: { ...source, lamps }, raw: true });
  await read(true);
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(cache, 'lamps.json'), 'utf8')), [[1.23, -2, 3, 1, 0.123, 0]]);
  await read(false);
  await assert.rejects(fs.stat(path.join(cache, 'lamps.json')));

  assert.equal(sourceOf({ source: { container: 'a.socpak' }, gameLamps: true })!.lamps, true);
  assert.equal(sourceOf({ source: { container: 'a.socpak' } })!.lamps, undefined);
  // only the paint file's own key counts, not what stands in `source`
  assert.equal(sourceOf({ source: { container: 'a.socpak', lamps: true } })!.lamps, undefined);
});

test('a hull station\'s lamps go through the same change of frame as its meshes', () => {
  const at = (x: number, y: number) => [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, 0]];
  // the whole layout stands 1000 m along x from the shell's own frame
  const moved = inFrame(
    [['hull', 'data/a.cgf', at(1000, 0)], ...lampRows([['hull', [1010, 5, 0], [1, 0, 0]]])],
    [['hull', 'data/a.cgf', at(0, 0)]],
    'hull',
  );
  assert.deepEqual(moved[1][2].map((r: number[]) => r[3]), [10, 5, 0]);
  assert.deepEqual(moved[1][3], [1, 0, 0]);
});
