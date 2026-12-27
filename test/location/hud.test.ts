/** Reading the game's position text from drawn sample pictures (scripts/hud-glyphs.py): made-up numbers. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { readHud, type Picture } from '../../shared/location/hud-read';

const picture = (name: string): Picture => {
  const p = fixture.pictures.find((x) => x.name === name)!;
  return { width: p.width, height: p.height, data: new Uint8Array(inflateSync(Buffer.from(p.gray, 'base64'))) };
};
const ROOT = { x: 22487898623.6, y: 37081092227, z: -4126.1 };
const close = (a: { x: number; y: number; z: number } | null, b: { x: number; y: number; z: number }, what: string) =>
  assert.ok(a && Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 0.5, `${what}: ${JSON.stringify(a)}`);

test('system position, camera position and direction are read, on a dark and a mixed background and larger', () => {
  for (const name of ['game', 'dark', 'dusk', 'large']) {
    const hud = readHud(picture(name));
    close(hud.root, ROOT, `${name} ${hud.lines.join(' | ')}`);
    close(hud.camPos, { x: -75099.154349, y: 190503.400012, z: -5.25 }, name);
    // the view direction is not used yet; on the noisy background it may be lost, but never read wrong
    if (name !== 'dusk' || hud.camDir) assert.deepEqual(hud.camDir, [81, 50, -21], name);
    // the size found is used again without measuring
    close(readHud(picture(name), hud.cells).root, ROOT, `${name} again`);
  }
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
  assert.ok(ms < 60, `${ms} ms`);
});
