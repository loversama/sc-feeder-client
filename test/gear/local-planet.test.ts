import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildPlanet, PLANET_FILES, planetFiles, unlikePlanet } from '../../electron/modules/planet-run';
import { loadPaint, planetOf } from '../../electron/modules/station-paint';

const planet = { system: 'sys', body: 'body1', recipe: { seed: 1 }, expect: { land: 0.5, cloud: 0.2 } };

test('a planet is built only near its approved numbers', () => {
  assert.equal(unlikePlanet({ land: 0.48, cloud: 0.17 }, planet.expect), null);
  assert.match(unlikePlanet({ land: 0.1, cloud: 0.2 }, planet.expect)!, /land/);
  assert.match(unlikePlanet({ land: 0.5, cloud: 0 }, planet.expect)!, /cloud/);
  assert.match(unlikePlanet({}, undefined)!, /land/);
});

test('a planet without sea or forests is one too', () => {
  assert.equal(unlikePlanet({ land: 1, cloud: 0.2 }, { land: 1, cloud: 0.2 }), null);
  assert.match(unlikePlanet({ land: 1, cloud: 0.2 }, undefined)!, /land/);
  assert.deepEqual(planetFiles({}).map(([key]) => key), ['height', 'climate', 'depth', 'terrain', 'weather']);
  assert.equal(planetFiles({ radius: 1, closeUp: {} }).length, Object.keys(PLANET_FILES).length);
});

test('a planet whose names could leave the folder is not one', () => {
  assert.ok(planetOf(planet));
  assert.equal(planetOf({ ...planet, body: '../x' }), null);
  assert.equal(planetOf({ ...planet, system: 'a\tb' }), null);
  assert.equal(planetOf({ ...planet, recipe: undefined }), null);
});

test('the paint bundle brings planets beside stations, and the off switch holds for them', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-'));
  const bundle = JSON.stringify({ v: 1, off: ['far-2'], files: {}, planets: { 'far-1': planet, 'far-2': planet, '../no': planet } });
  const paint = await loadPaint(dir, async () => bundle, () => {});
  assert.deepEqual([...paint!.stations.keys()], ['far-1', 'far-2']);
  assert.equal(paint!.off('far-2'), true);
  assert.equal(paint!.stations.get('far-1')!.planet!.body, 'body1');
  await fs.rm(dir, { recursive: true, force: true });
});

test('the settlements\' own files are kept for the painter of their buildings, all of them or none', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-'));
  const helperDir = path.join(dir, 'helper');
  const keep = path.join(dir, 'keep');
  const kept = path.join(keep, 'planet', 'body1', 'sites');
  let numbers = [3, 7];
  let missing: string[] = [];
  const helper = {
    async send([job]: string[]) {
      if (job === 'reads') return [{ ok: true, data: [] }];
      await fs.mkdir(path.join(helperDir, 'planet', 'body1'), { recursive: true });
      if (numbers.length) await fs.mkdir(path.join(helperDir, 'planet', 'body1', 'sites'), { recursive: true });
      for (const name of Object.values(PLANET_FILES)) await fs.writeFile(path.join(helperDir, 'planet', 'body1', name), name);
      for (const n of numbers) await fs.writeFile(path.join(helperDir, 'planet', 'body1', 'sites', `${n}.json`), '{}');
      return [{ ok: true, data: { land: 0.5, cloud: 0.2, missing } }];
    },
  };
  const named = { ...planet, recipe: { settlements: { a: 'A' } } };
  await buildPlanet('far-1', named, helper, helperDir, path.join(dir, 'out'), keep);
  assert.deepEqual((await fs.readdir(kept)).sort(), ['3.json', '7.json']);
  // a later build replaces them as a whole
  numbers = [9];
  await buildPlanet('far-1', named, helper, helperDir, path.join(dir, 'out'), keep);
  assert.deepEqual(await fs.readdir(kept), ['9.json']);
  assert.deepEqual(await fs.readdir(path.dirname(kept)), ['sites']);
  // one the game's list no longer has is named beside the others
  missing = ['B'];
  await buildPlanet('far-1', named, helper, helperDir, path.join(dir, 'out'), keep);
  assert.deepEqual((await fs.readdir(kept)).sort(), ['9.json', 'missing.json']);
  // none at all: the planet is still built, and what was kept goes
  numbers = [];
  missing = ['A', 'B'];
  const made = await buildPlanet('far-1', named, helper, helperDir, path.join(dir, 'out'), keep);
  assert.ok(made.files.height);
  assert.deepEqual(await fs.readdir(kept), ['missing.json']);
  await fs.rm(dir, { recursive: true, force: true });
});

test('the files are listed by what is in them, and a failed job builds nothing', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'planet-'));
  const helperDir = path.join(dir, 'helper');
  const helper = {
    async send([job]: string[]) {
      if (job === 'reads') return [{ ok: true, data: [['a.dds', 'sum']] }];
      await fs.mkdir(path.join(helperDir, 'planet', 'body1'), { recursive: true });
      for (const name of Object.values(PLANET_FILES)) await fs.writeFile(path.join(helperDir, 'planet', 'body1', name), name);
      return [{ ok: true, data: { land: 0.5, cloud: 0.2 } }];
    },
  };
  const whole = { ...planet, recipe: { radius: 1, closeUp: {} } };
  const made = await buildPlanet('far-1', whole, helper, helperDir, path.join(dir, 'out'), path.join(dir, 'keep'));
  assert.deepEqual(Object.keys(made.files), ['height', 'climate', 'depth', 'cover', 'ecology', 'sites', 'terrain', 'weather', 'soil', 'leaves', 'crown', 'tree0', 'tree1']);
  assert.match(made.files.height.file, /^far-1\.height\.[0-9a-f]{12}\.bin$/);
  assert.equal((await fs.readdir(path.join(dir, 'out'))).length, 13);
  assert.deepEqual(made.reads, [['a.dds', 'sum']]);
  await assert.rejects(buildPlanet('far-1', planet, { send: async () => [{ ok: false, error: 'no such entry' }] }, helperDir, dir, dir), /no such entry/);
  await fs.rm(dir, { recursive: true, force: true });
});
