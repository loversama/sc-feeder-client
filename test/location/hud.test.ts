/** Reading the game's position text from drawn sample pictures (scripts/hud-glyphs.py): made-up numbers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { parseHud, readHud, type Picture } from '../../shared/location/hud-read';

const picture = (name: string): Picture => {
  const p = fixture.pictures.find((x) => x.name === name)!;
  return { width: p.width, height: p.height, data: new Uint8Array(inflateSync(Buffer.from(p.gray, 'base64'))) };
};
const metres = (line: string) => [...line.matchAll(/(-?\d+\.\d+)km/g)].map((m) => Number(m[1]) * 1000);
const [lx, ly, lz] = metres(fixture.lines[2]), [rx, ry, rz] = metres(fixture.lines[4]);
const LOCAL = { x: lx, y: ly, z: lz }, ROOT = { x: rx, y: ry, z: rz };
const close = (a: { x: number; y: number; z: number } | null | undefined, b: { x: number; y: number; z: number }, what: string) =>
  assert.ok(a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5, `${what}: ${JSON.stringify(a)}`);

for (const name of ['game', 'clutter', 'dark', 'dusk', 'large']) {
  test(`the system's row, the planet's row and the camera's direction are read: ${name}`, () => {
    const hud = readHud(picture(name));
    close(hud.root, ROOT, `${name} ${hud.lines.join(' | ')}`);
    close(hud.zones.find((z) => Math.abs(z.z - LOCAL.z) < 1), LOCAL, `${name} ${hud.lines.join(' | ')}`);
    // on the noisy background the direction may be lost, but never read wrong
    if (name !== 'dusk' || hud.camDir) assert.deepEqual(hud.camDir, [-117, 38, 104], `${name} ${hud.lines.join(' | ')}`);
    // the size found is used again without measuring
    close(readHud(picture(name), hud.cells).root, ROOT, `${name} again`);
  });
}

test('rows are told apart by name, with O for 0 put right; a ship\'s own row is never the system\'s', () => {
  const hud = parseHud(['Zone: TEST_Ship Pos: -O.O0m 8.26m O.30m', 'Zone: 5olar5vstem_1?Pos:?1.5000km -2.0000km O.5000km', 'CamCir: -1O2 4 9 FOV: 68']);
  assert.deepEqual(hud, { root: { x: 1500, y: -2000, z: 500 }, zones: [{ x: -0, y: 8.26, z: 0.3 }], camDir: [-102, 4, 9] });
});

test('text lost in glare gives nothing rather than a wrong number; an empty picture gives nothing', () => {
  const hud = readHud(picture('glare'));
  if (hud.root) close(hud.root, ROOT, 'glare');
  assert.equal(readHud({ width: 300, height: 100, data: new Uint8Array(30_000) }).root, null);
});

test('one reading costs little', () => {
  const pic = picture('game'), cells = readHud(pic).cells;
  const start = process.cpuUsage();
  for (let i = 0; i < 100; i++) {
    // the sky behind changes from reading to reading, so no row is taken over from the one before
    const data = pic.data.map((v, at) => (v < 200 && (at + i) % 7 === 0 ? v + 1 : v));
    assert.ok(readHud({ ...pic, data }, cells).root);
  }
  const ms = process.cpuUsage(start).user / 1000 / 100;
  console.log(`# ${pic.width}x${pic.height}: ${ms.toFixed(1)} ms of processor a reading`);
  assert.ok(ms < 90, `${ms} ms`);
});
