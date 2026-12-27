/** What is taken from the screen, and when typing takes over again. Made-up positions. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import fixture from './hud-pictures.json';
import { HudCheck, framesAgree } from '../../shared/location/hud-check';
import { ALL_BODIES } from '../../shared/location/geo';
import { HudWatch, HUD_LOST_MS, LOOK_MS, LOOK_LATE_MS, type HudDeps } from '../../electron/modules/location/hud-watch';
import { viewOf, forwardOf } from '../../shared/location/hud-view';
import { namesDisplayInfo } from '../../electron/modules/telemetry/user-cfg';
import { readHud, type Picture } from '../../shared/location/hud-read';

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

const sample = fixture.pictures.find((x) => x.name === 'game')!;
const picture: Picture = { width: sample.width, height: sample.height, data: new Uint8Array(inflateSync(Buffer.from(sample.gray, 'base64'))) };
const blank: Picture = { ...picture, data: new Uint8Array(sample.width * sample.height) };

/** A watch with a stand-in screen; `run(ms)` ticks it twice a second for that long. */
function rig(over: Partial<HudDeps> = {}) {
  const r = { now: 0, shown: picture as Picture | 'away', looks: [] as number[], taken: [] as unknown[], released: 0, wanted: true, inGame: true, named: false };
  const watch = new HudWatch({
    wanted: () => r.wanted,
    inGame: () => r.inGame,
    named: () => r.named,
    read: async (known) => (r.looks.push(r.now), r.shown === 'away' ? 'away' : readHud(r.shown, known)),
    release: () => r.released++,
    motion: () => ({ speed: 0, quantum: false }),
    // the sample's two rows are made up; in a system where no body is near them only the pair of readings decides
    system: () => 'nyx',
    take: (v) => r.taken.push(v),
    log: () => {},
    now: () => r.now,
    ...over,
  });
  const run = async (ms: number) => {
    for (const end = r.now + ms; r.now < end; r.now += 500) await watch.tick();
  };
  return { r, watch, run };
}

test('finds the text by itself, reads once a second, and gives way when it goes', async () => {
  const { r, watch, run } = rig();
  await run(4000);
  assert.equal(r.looks[0], 0, 'looked at once');
  assert.ok(r.taken.length >= 2 && watch.working, `${r.taken.length} taken`);
  assert.ok(watch.view, 'the direction is there too');
  r.shown = blank;
  await run(HUD_LOST_MS + 1000);
  assert.ok(!watch.working && watch.view === null);
  r.wanted = false;
  await watch.tick();
  assert.equal(r.released, 1);
});

test('without the text: a look every minute for five, then every five', async () => {
  const { r, run } = rig();
  r.shown = blank;
  await run(16 * 60_000);
  const gaps = r.looks.slice(1).map((t, i) => t - r.looks[i]);
  assert.deepEqual(gaps, [...Array(5).fill(LOOK_MS), LOOK_LATE_MS, LOOK_LATE_MS]);
});

test('looks when the loading ends, and at once when the settings file names the text', async () => {
  const { r, run } = rig();
  r.inGame = false;
  r.shown = blank;
  await run(20_000);
  assert.equal(r.looks.length, 0);
  r.inGame = true;
  await run(1000);
  assert.deepEqual(r.looks, [20_000]);
  r.named = true;
  await run(1000);
  assert.equal(r.looks.length, 2);
});

test('a few soon looks after the text goes: a menu over it costs little time', async () => {
  const { r, watch, run } = rig();
  await run(4000);
  r.shown = blank;
  await run(8000);
  r.shown = picture;
  await run(12_000);
  assert.ok(watch.working);
});

test('out of the game: nothing counts, and back in it there is time to read before anything is typed', async () => {
  const { r, watch, run } = rig();
  await run(4000);
  r.shown = 'away';
  await run(120_000);
  assert.ok(!watch.working);
  r.shown = picture;
  await run(1000);
  assert.ok(watch.working);
});

test('stopped while a look is under way: the answer counts for nothing', async () => {
  let answer!: () => void;
  const { r, watch } = rig({ read: () => new Promise((done) => (answer = () => done(readHud(picture)))) });
  const under = watch.tick();
  r.wanted = false;
  await watch.tick();
  answer();
  await under;
  assert.ok(!watch.working);
  assert.equal(r.released, 1);
});

test('the settings file switches the text on with 1 to 3 only', () => {
  for (const t of ['r_DisplayInfo=2', 'con_x=1\r\n  r_displayinfo = 3 ; note', 'r_DisplayInfo = 1']) assert.ok(namesDisplayInfo(t), t);
  for (const t of ['r_DisplayInfo=0', 'r_DisplayInfo=4', 'r_DisplayInfo=20', '; r_DisplayInfo=2', '']) assert.ok(!namesDisplayInfo(t), t);
});

test('the camera direction: turn and tilt, and the compass heading on a body', () => {
  const near = (v: { x: number; y: number; z: number }, x: number, y: number, z: number) => assert.ok(Math.hypot(v.x - x, v.y - y, v.z - z) < 1e-9, JSON.stringify(v));
  near(forwardOf([0, 0, 0]), 0, 1, 0);
  near(forwardOf([90, 0, 0]), 0, 0, 1);
  near(forwardOf([0, 0, 90]), -1, 0, 0);
  // standing on the body's +x side: +z is its north
  const at = { x: body.centre.x + body.radius, y: body.centre.y, z: body.centre.z };
  const north = viewOf([90, 0, 0], at, 0, body.system);
  assert.ok(Math.abs(north.pitch!) < 0.01, 'along the ground here');
  assert.ok(Math.min(north.heading!, 360 - north.heading!) < 0.1, `north: ${north.heading}`);
  const up = viewOf([0, 0, -90], at, 0, body.system);
  assert.ok(up.pitch! > 89 && up.heading === null, 'straight up has no heading');
  assert.equal(viewOf([0, 0, 0], { x: body.centre.x + 9e11, y: 0, z: 0 }, 0, body.system).heading, null, 'out in space');
});
