import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ShipModelCache, findShip, type ShipManifest } from '../../electron/modules/ship-models/ship-model-cache';

const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const glb = (n: number, fill: number) => new Uint8Array(n).fill(fill);

/** A fake voidlog.gg: manifest + files, counting requests. */
function server(ships: Record<string, number>, opts: { corrupt?: boolean } = {}) {
  const files = new Map<string, Uint8Array>();
  const m: ShipManifest = { version: 1, generatedAt: 't', credit: 'credit', ships: {} };
  let fill = 1;
  for (const [cls, size] of Object.entries(ships)) {
    const b = glb(size, fill++);
    const f = `${cls}.view.${sha(b).slice(0, 12)}.glb`;
    files.set(f, b);
    m.ships[cls] = { length: 20, lods: { view: { url: `/api/ship-models/f/${f}`, bytes: b.length, sha256: sha(b), triangles: 1 } } };
  }
  const calls: string[] = [];
  let down = false;
  const fetch = (async (url: string) => {
    calls.push(url);
    if (down) throw new Error('offline');
    const u = new URL(url);
    if (u.pathname === '/api/ship-models') return new Response(JSON.stringify(m));
    const b = files.get(u.pathname.split('/').pop()!);
    if (!b) return new Response('', { status: 404 });
    return new Response(opts.corrupt ? glb(b.length, 0xee) : b);
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls, m, setDown: (d: boolean) => (down = d) };
}
const dir = () => mkdtempSync(path.join(tmpdir(), 'ship-models-'));

test('finds a ship by class, case and variant suffixes ignored', () => {
  const { m } = server({ aegs_gladius: 10, aegs_idris_p: 10 });
  assert.equal(findShip(m, 'AEGS_Gladius'), 'aegs_gladius');
  assert.equal(findShip(m, 'AEGS_Idris_P_Pirate'), 'aegs_idris_p');
  assert.equal(findShip(m, 'nope_ship'), null);
  assert.equal(findShip(m, '../etc'), null);
});

test('fetches once, checks the hash, then serves from disk', async () => {
  const s = server({ aegs_gladius: 1000 });
  const d = dir();
  const c = new ShipModelCache({ dir: d, api: 'https://api.test', fetch: s.fetch });
  const a = await c.get('AEGS_Gladius', 'view');
  assert.equal(a?.key, 'aegs_gladius');
  assert.equal(a?.bytes.length, 1000);
  assert.equal(a?.credit, 'credit');
  const fileCalls = () => s.calls.filter((u) => u.includes('/f/')).length;
  assert.equal(fileCalls(), 1);
  // A fresh cache object (app restart) reads it from disk.
  const c2 = new ShipModelCache({ dir: d, api: 'https://api.test', fetch: s.fetch });
  assert.equal((await c2.get('aegs_gladius'))?.sha256, a?.sha256);
  assert.equal(fileCalls(), 1);
  // Two at once: one download.
  const d3 = dir();
  const c3 = new ShipModelCache({ dir: d3, api: 'https://api.test', fetch: s.fetch });
  await Promise.all([c3.get('aegs_gladius'), c3.get('aegs_gladius')]);
  assert.equal(fileCalls(), 2);
});

test('refuses a download whose hash differs, and refetches a damaged file', async () => {
  const bad = server({ aegs_gladius: 100 }, { corrupt: true });
  const d = dir();
  assert.equal(await new ShipModelCache({ dir: d, api: 'https://api.test', fetch: bad.fetch }).get('aegs_gladius'), null);
  assert.ok(!readdirSync(d).some((f) => f.endsWith('.glb')));

  const good = server({ aegs_gladius: 100 });
  const d2 = dir();
  const c = new ShipModelCache({ dir: d2, api: 'https://api.test', fetch: good.fetch });
  const m = await c.get('aegs_gladius');
  const f = readdirSync(d2).find((x) => x.endsWith('.glb'))!;
  writeFileSync(path.join(d2, f), 'damaged');
  const again = await new ShipModelCache({ dir: d2, api: 'https://api.test', fetch: good.fetch }).get('aegs_gladius');
  assert.equal(again?.sha256, m?.sha256);
});

test('keeps under the size cap, dropping the least recently used', async () => {
  const s = server({ a_one: 400, b_two: 400, c_three: 400 });
  let t = 0;
  const d = dir();
  const c = new ShipModelCache({ dir: d, api: 'https://api.test', fetch: s.fetch, maxBytes: 900, now: () => ++t });
  await c.get('a_one');
  await c.get('b_two');
  await c.get('a_one'); // a is now newer than b
  await c.get('c_three');
  const left = readdirSync(d).filter((f) => f.endsWith('.glb')).map((f) => f.split('.')[0]).sort();
  assert.deepEqual(left, ['a_one', 'c_three']);
  assert.ok((await c.size()) <= 900);
});

test('offline: uses the manifest and files already on disk', async () => {
  const s = server({ aegs_gladius: 100 });
  const d = dir();
  await new ShipModelCache({ dir: d, api: 'https://api.test', fetch: s.fetch }).get('aegs_gladius');
  s.setDown(true);
  const c = new ShipModelCache({ dir: d, api: 'https://api.test', fetch: s.fetch });
  assert.equal((await c.get('aegs_gladius'))?.bytes.length, 100);
  assert.equal(await c.get('drak_cutlass'), null);
});

test('only downloads from its own server', async () => {
  const s = server({ aegs_gladius: 100 });
  s.m.ships.aegs_gladius.lods.view!.url = 'https://evil.test/api/ship-models/f/aegs_gladius.view.000000000000.glb';
  assert.equal(await new ShipModelCache({ dir: dir(), api: 'https://api.test', fetch: s.fetch }).get('aegs_gladius'), null);
  assert.ok(!s.calls.some((u) => u.startsWith('https://evil.test')));
});
