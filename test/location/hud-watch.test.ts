/** What is taken from the screen, and when typing takes over again. Made-up positions. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { HudCheck, framesAgree } from '../../shared/location/hud-check';
import { ALL_BODIES } from '../../shared/location/geo';
import { HudWatch, HUD_LOST_MS } from '../../electron/modules/location/hud-watch';
import type { Picture } from '../../shared/location/hud-read';

const body = ALL_BODIES[0];
const at = (dx: number) => ({ x: body.centre.x + dx, y: body.centre.y + body.radius, z: body.centre.z + 1000 });
const cam = (dx: number) => ({ x: Math.hypot(dx, body.radius), y: 0, z: 1000 });

test('the two rows have to agree near a body', () => {
  assert.ok(framesAgree(at(0), cam(0), body.system));
  assert.ok(!framesAgree(at(0), { ...cam(0), z: 9000 }, body.system), 'a wrong digit in the height');
  assert.ok(!framesAgree({ ...at(0), y: at(0).y + 50_000 }, cam(0), body.system), 'a wrong digit in the system line');
});

test('a reading is taken only when the one before supports it', () => {
  const c = new HudCheck();
  const read = (dx: number, ms: number, speed: number | null) => c.accept({ root: at(dx), camPos: cam(dx) }, ms, speed, body.system);
  assert.equal(read(0, 0, 0), null, 'the first alone proves nothing');
  assert.ok(read(10, 1000, 10));
  assert.equal(read(5000, 2000, 10), null, 'further than the speed allows');
  assert.equal(read(20, 3000, 10), null, 'the pair starts again');
  assert.ok(read(30, 4000, 10));
  assert.equal(read(40, 20_000, 10), null, 'too long ago');
  // open space: one row, the speed decides
  const space = (x: number) => ({ root: { x, y: 9e11, z: 0 }, camPos: null });
  assert.equal(c.accept(space(1000), 21_000, 1000, body.system), null);
  assert.ok(c.accept(space(2000), 22_000, 1000, body.system));
});

test('reads by itself, rests when the text is gone, and looks less often then', async () => {
  const p = fixture.pictures.find((x) => x.name === 'game')!;
  const picture: Picture = { width: p.width, height: p.height, data: new Uint8Array(inflateSync(Buffer.from(p.gray, 'base64'))) };
  const blank: Picture = { width: p.width, height: p.height, data: new Uint8Array(p.width * p.height) };
  let shown = picture, now = 0, grabs = 0, released = 0, wanted = true;
  const taken: unknown[] = [];
  const watch = new HudWatch({
    wanted: () => wanted,
    grab: async () => (grabs++, shown),
    release: () => released++,
    motion: () => ({ speed: 0, quantum: false }),
    // the sample's two rows are made up; in a system where no body is near them only the pair of readings decides
    system: () => 'nyx',
    take: (v) => taken.push(v),
    log: () => {},
    now: () => now,
  });
  for (; now <= 3000; now += 500) await watch.tick();
  assert.ok(taken.length >= 2, `${taken.length} taken`);
  assert.ok(watch.working);
  shown = blank;
  const before = grabs, last = now;
  for (; now <= last + 120_000; now += 500) await watch.tick();
  assert.ok(!watch.working && now - last > HUD_LOST_MS);
  assert.ok(grabs - before <= 12, `${grabs - before} looks in two minutes`);
  wanted = false;
  await watch.tick();
  assert.equal(released, 1);
});
