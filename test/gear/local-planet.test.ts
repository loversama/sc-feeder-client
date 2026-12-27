import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { buildPlanet, PLANET_FILES, unlikePlanet } from '../../electron/modules/planet-run';
import { loadPaint, planetOf } from '../../electron/modules/station-paint';

const planet = { system: 'sys', body: 'body1', recipe: { seed: 1 }, expect: { land: 0.5, cloud: 0.2 } };

test('a planet is built only near its approved numbers', () => {
  assert.equal(unlikePlanet({ land: 0.48, cloud: 0.17 }, planet.expect), null);
  assert.match(unlikePlanet({ land: 0.1, cloud: 0.2 }, planet.expect)!, /land/);
  assert.match(unlikePlanet({ land: 0.5, cloud: 0 }, planet.expect)!, /cloud/);
  assert.match(unlikePlanet({}, undefined)!, /land/);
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
  const made = await buildPlanet('far-1', planet, helper, helperDir, path.join(dir, 'out'));
  assert.deepEqual(Object.keys(made.files), ['height', 'climate', 'depth', 'cover', 'ecology', 'sites', 'terrain', 'weather', 'soil', 'leaves', 'crown', 'tree0', 'tree1']);
  assert.match(made.files.height.file, /^far-1\.height\.[0-9a-f]{12}\.bin$/);
  assert.equal((await fs.readdir(path.join(dir, 'out'))).length, 13);
  assert.deepEqual(made.reads, [['a.dds', 'sum']]);
  await assert.rejects(buildPlanet('far-1', planet, { send: async () => [{ ok: false, error: 'no such entry' }] }, helperDir, dir), /no such entry/);
  await fs.rm(dir, { recursive: true, force: true });
});
