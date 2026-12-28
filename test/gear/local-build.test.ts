import { gearRank, nothingKnown } from '../../shared/local3d-order';
/** The development source that builds models on this PC (gear-build.ts), with a made-up builder. */
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { builtGearModels, buildWaits, gearBuildOn, neverBuilt, pieceOf, SETTLE_MS, type Piece } from '../../electron/modules/gear-build';
import { readJson, readPacked, stampOf, writeJson, writePacked } from '../../helper/local3d/bake/files.mjs';
import { openBuilder } from '../../helper/local3d/bake/builder.mjs';
import { BUILDER, pieceStamp, stampId } from '../../helper/local3d/bake/kinds.mjs';
import { allGear } from '../../electron/modules/gear-queue';
import { gameArchive } from '../../electron/modules/local3d-paths';
import { STAND_IN } from '../../shared/telemetry/gear-set';
import { inTheWay, PAUSES_MS } from '../../electron/modules/local3d-errors';

const HELMET = 'made_up_heavy_helmet_01';
const RIFLE = 'made_up_rifle_01';
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
/**
 * At least `ms`, and then until no file work is left: on a busy PC the builder's reads and writes outlast any fixed
 * pause.
 */
const sleep = async (ms = 25) => {
  await pause(ms);
  for (let quiet = 0; quiet < 3; ) {
    await pause(2);
    quiet = process.getActiveResourcesInfo().some((r) => r.startsWith('FSReq')) ? 0 : quiet + 1;
  }
};

/** Waits for a state: on a busy PC no fixed pause is long enough. */
const until = async (is: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 500 && !(await is()); i++) await sleep(10);
  assert.ok(await is());
};

/** Works like builder.mjs: what is put to the front goes first; `step` builds one piece into the manifest. */
function rig(change: { running?: boolean; idleMs?: number; free?: number; archive?: string | null; writtenAt?: number; everything?: string[]; own?: string[]; work?: string; disk?: number; around?: string[]; station?: () => number; atOnce?: number; opening?: () => Promise<void> } = {}) {
  const queue: Array<{ piece: Piece; done: () => void; fail: (e: Error) => void; promise: Promise<unknown> }> = [];
  const waitingFor = (piece: Piece) => {
    const item = { piece } as (typeof queue)[number];
    item.promise = new Promise((resolve, reject) => Object.assign(item, { done: () => resolve('made'), fail: reject }));
    return item;
  };
  const log = { opened: 0, closed: 0, aborted: 0, built: [] as string[], atOnce: [] as number[], told: [] as string[][], warned: [] as string[], pending: [] as string[], waiting: [] as Array<string | null> };
  const machine = { disk: change.disk ?? 100e9, free: change.free ?? 16e9, archive: change.archive === undefined ? 'now' : change.archive, writtenAt: change.writtenAt ?? 0, time: 1e9 };
  const manifest: { items: Record<string, { slot: string; paint: string[]; files: Record<string, unknown> }>; bodies: Record<string, unknown> } = { items: {}, bodies: {} };
  const game = { running: change.running ?? false };
  const work = change.work ?? path.join(os.tmpdir(), `vl-built-${process.pid}-${Math.random().toString(36).slice(2)}`);
  const dir = path.join(work, 'models');
  const write = async () => (await fs.mkdir(dir, { recursive: true }), fs.writeFile(path.join(dir, 'manifest.json'), JSON.stringify(manifest)));
  const builtFrom: Record<string, string> = {};
  const models = builtGearModels({
    models: dir,
    idleMs: change.idleMs ?? 10_000,
    tellMs: 1,
    gameRunning: () => game.running,
    built: (classes) => log.told.push(classes),
    pending: (keys) => (log.pending = keys),
    waiting: (why) => log.waiting.push(why),
    archive: async () => (machine.archive === null ? null : { id: machine.archive, writtenAt: machine.writtenAt }),
    now: () => machine.time,
    everything: change.everything && { classes: async () => change.everything!, own: () => change.own ?? [] },
    freeBytes: () => machine.free,
    order: change.around && {
      version: () => 0,
      rank: () => ({ key, otherBody }) => gearRank({ cls: '', key, otherBody, firstColour: true }, { ...nothingKnown(), party: { gear: new Set(change.around), places: new Set() } }),
    },
    stationRank: change.station,
    freeDisk: () => machine.disk,
    warn: (m) => log.warned.push(m),
    atOnce: change.atOnce,
    open: async (atOnce) => {
      log.opened++;
      log.atOnce.push(atOnce);
      await change.opening?.();
      return {
        piece: (piece, options) =>
          {
            // one promise a piece, as the real one: asking again only moves it
            const at = queue.findIndex((q) => q.piece.cls === piece.cls && q.piece.body === piece.body);
            const item = at >= 0 ? queue.splice(at, 1)[0] : waitingFor(piece);
            if (options?.front) queue.unshift(item);
            else queue.push(item);
            return item.promise;
          },
        close: async () => void log.closed++,
        abort: async () => void (log.aborted++, queue.splice(0).forEach((q) => q.fail(Error('helper ended with null')))),
      };
    },
  });
  const step = async (error?: string) => {
    const next = queue.shift()!;
    if (error) next.fail(Error(error));
    else {
      const { cls, body } = next.piece;
      const item = (manifest.items[cls] ??= { slot: 'x', paint: [], files: {} });
      item.files[body] = { file: `${cls}.000000000000.bin` };
      if (cls === STAND_IN) manifest.bodies[body] = { file: `body_${body}.lod0.000000000000.bin` };
      log.built.push(`${cls}.${body}`);
      builtFrom[`${cls}.${body}`] = pieceStamp(stampId(machine.archive!), cls);
      await write();
      await fs.writeFile(path.join(work, 'built-from.json'), JSON.stringify(builtFrom));
      next.done();
    }
    await sleep();
  };
  const waiting = () => queue.map((q) => `${q.piece.cls}.${q.piece.body}`);
  const die = () => queue.splice(0).forEach((q, i) => q.fail(Object.assign(Error('helper ended with 134'), { during: i === 0 })));
  return { models, step, die, waiting, log, game, dir, machine, manifest, work, write };
}

test('the switch: off unless asked for, and never in a packaged app', () => {
  assert.equal(gearBuildOn(false, {}), false);
  assert.equal(gearBuildOn(false, { VOIDLOG_GEAR_BUILD: '0' }), false);
  assert.equal(gearBuildOn(false, { VOIDLOG_GEAR_BUILD: '1' }), true);
  assert.equal(gearBuildOn(true, { VOIDLOG_GEAR_BUILD: '1' }), false);
  // a packaged app builds after the stored yes, and only then
  assert.equal(gearBuildOn(true, {}, true), true);
});

test('the game archive is found from what the app already knows', () => {
  const root = path.join('games', 'StarCitizen');
  const live = path.join(root, 'LIVE', 'Data.p4k');
  const ptu = path.join(root, 'PTU', 'Data.p4k');
  const logPath = path.join(root, 'PTU', 'Game.log');
  const there = (...files: string[]) => (file: string) => files.includes(file);
  assert.equal(gameArchive({ root, logPath, exists: there(live, ptu) }), live, 'LIVE before the channel last played');
  assert.equal(gameArchive({ root, logPath, exists: there(ptu) }), ptu);
  assert.equal(gameArchive({ root: '', logPath, exists: there(live, ptu) }), ptu, 'a single Game.log, no game folder');
  assert.equal(gameArchive({ root, logPath, exists: there() }), null);
});

test('without a game archive the builder says so and starts nothing', async () => {
  const r = rig({ archive: null });
  await r.models.set([RIFLE], 'm');
  await sleep();
  assert.equal(r.log.opened, 0);
  assert.deepEqual(r.log.waiting, ['nogame']);
  await r.models.dispose();
});

test('worn pieces are built for a body, carried ones once', () => {
  assert.deepEqual(pieceOf(HELMET, 'f'), { cls: HELMET, how: 'worn', body: 'f' });
  assert.deepEqual(pieceOf('made_up_heavy_backpack_01', 'f'), { cls: 'made_up_heavy_backpack_01', how: 'rigid', body: 's' });
  assert.deepEqual(pieceOf(RIFLE, 'm'), { cls: RIFLE, how: 'rigid', body: 's' });
});

test('a view gets what is built at once; the rest is asked for, the body first, and told when it is there', async () => {
  const r = rig();
  assert.deepEqual(await r.models.set([HELMET, RIFLE], 'm'), { items: {}, bodies: {}, heads: undefined });
  await sleep();
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`, `${HELMET}.m`, `${RIFLE}.s`]);
  await r.step();
  await r.step();
  assert.deepEqual(r.log.told, [[STAND_IN], [HELMET]]);
  const set = await r.models.set([HELMET, RIFLE], 'm');
  assert.deepEqual(Object.keys(set.items), [STAND_IN, HELMET]);
  assert.ok(set.bodies.m);
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`], 'not asked twice');
  await r.models.dispose();
});

test('what is asked for last goes to the front, and the other body is built when a view wants it', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  await sleep();
  await r.step();
  await r.step();
  await r.models.set([RIFLE], 'm');
  const female = await r.models.set([HELMET], 'f');
  await sleep();
  // the male shape is never drawn on the female body
  assert.equal(female.items[HELMET], undefined);
  assert.deepEqual(r.waiting(), [`${STAND_IN}.f`, `${HELMET}.f`, `${RIFLE}.s`]);
  await r.models.dispose();
});

test('nothing is built while the game runs; it is afterwards', async () => {
  const r = rig({ running: true });
  await r.models.set([HELMET], 'm');
  await sleep();
  assert.equal(r.log.opened, 0);
  r.game.running = false;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 1);
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`, `${HELMET}.m`]);
  await r.models.dispose();
});

test('the helper stopping for the game loses nothing: the next builder takes it up', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  await sleep();
  r.game.running = true;
  r.models.gameChanged(true);
  // told again at the next look: once is enough
  r.models.gameChanged(true);
  await sleep();
  assert.equal(r.log.aborted, 1);
  assert.equal(r.log.closed, 0, 'not finished off first');
  r.game.running = false;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 2);
  assert.deepEqual(r.waiting().sort(), [`${HELMET}.m`, `${STAND_IN}.m`].sort());
  await r.models.dispose();
});

test('the helper seeing the game before the app does is no failure: it waits for the next look', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  await sleep();
  // the app has not looked yet: it still takes the game for closed
  await r.step('helper stopped: game running');
  await sleep();
  assert.equal(r.log.opened, 1, 'not started again at once');
  assert.equal(r.log.waiting.at(-1), 'game');
  assert.equal(r.log.warned.length, 0);
  // the next look finds no game after all: taken up again
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 2);
  // however often this happens, the builder is never given up
  for (let i = 0; i < 5; i++) {
    await r.step('helper stopped: game running');
    r.models.gameChanged(false);
    await sleep();
  }
  assert.equal(r.log.opened, 7);
  assert.ok(!r.log.waiting.includes('helper'));
  assert.ok(r.waiting().includes(`${HELMET}.m`) || r.waiting().includes(`${STAND_IN}.m`));
  await r.models.dispose();
});

test('once ended (quit, update install) no helper is ever started again', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  await sleep();
  assert.equal(r.log.opened, 1);
  await r.models.dispose();
  // the game poll and a view are still there for a moment
  r.models.gameChanged(false);
  await r.models.set([HELMET], 'f');
  r.models.setOn(true);
  await sleep();
  assert.equal(r.log.opened, 1);
});

test('a piece that cannot be built is said once and not asked for again; an idle builder is closed and reopened', async () => {
  const r = rig({ idleMs: 40 });
  await r.models.set([RIFLE], 'm');
  await sleep();
  await r.step();
  await r.step('no entity record');
  assert.equal(r.log.warned.length, 1);
  await sleep(100);
  assert.equal(r.log.closed, 1);
  await r.models.set([RIFLE], 'm');
  await sleep();
  assert.equal(r.log.opened, 1, 'nothing left to build');
  await r.models.set([HELMET], 'm');
  await sleep();
  assert.equal(r.log.opened, 2);
  await r.models.dispose();
});

test('files come from the folder of built models only', async () => {
  const r = rig();
  await fs.mkdir(r.dir, { recursive: true });
  await fs.writeFile(path.join(r.dir, 'body_m.0123456789ab.bin'), 'x');
  assert.equal((await r.models.file('body_m.0123456789ab.bin'))?.length, 1);
  for (const bad of ['../body_m.0123456789ab.bin', 'manifest.json', 'gone.0123456789ab.bin', 5]) assert.equal(await r.models.file(bad), null);
});

test('a helper that keeps ending on its own is given up after three tries', async () => {
  const r = rig();
  for (let n = 0; n < 5; n++) {
    await r.models.set([RIFLE], 'm');
    await sleep();
    while (r.waiting().length) await r.step('helper ended with 9');
    r.models.gameChanged(false);
    await sleep();
  }
  assert.equal(r.log.opened, 3);
  await r.models.dispose();
});

test('the views are told what still waits; what cannot be built no longer reads as waiting, except the body', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  assert.deepEqual(r.log.pending.sort(), [`${HELMET}.m`, `${STAND_IN}.m`].sort());
  await sleep();
  await r.step('no entity record');
  assert.deepEqual(r.log.pending.sort(), [`${HELMET}.m`, `${STAND_IN}.m`].sort(), 'the grey figure stays without a body');
  await r.step('no entity record');
  assert.deepEqual(r.log.pending, [`${STAND_IN}.m`], 'the helmet is drawn as any piece without a model');
  await r.models.set([HELMET], 'm');
  assert.deepEqual(r.log.pending, [`${STAND_IN}.m`]);
  await r.models.dispose();
});

test('nothing starts while the game files are being written; what failed is tried again once they changed', async () => {
  const r = rig();
  await r.models.set([RIFLE], 'm');
  await sleep();
  await r.step();
  await r.step('half a file');
  assert.deepEqual(r.waiting(), []);
  // the launcher starts to patch: no game process, the archive changes look after look
  r.machine.archive = 'patching';
  r.machine.writtenAt = r.machine.time;
  r.models.gameChanged(false);
  await sleep();
  r.machine.time += SETTLE_MS - 1;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 1, 'not yet');
  assert.equal(r.log.closed + r.log.aborted, 1, 'the builder on the old files ended');
  assert.equal(r.log.waiting.at(-1), 'update');
  r.machine.time += 1;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 2);
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
  assert.equal(r.log.waiting.at(-1), null);
  await r.models.dispose();
});

test('files written a moment before the app started wait out the two minutes too', async () => {
  const r = rig({ writtenAt: 1e9 - 60_000 });
  await r.models.set([RIFLE], 'm');
  await sleep();
  assert.equal(r.log.opened, 0);
  assert.deepEqual(r.log.waiting, ['update']);
  r.machine.time += SETTLE_MS;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 1);
  await r.models.dispose();
});

test('half a file left by a crash counts as empty, and files are written beside and renamed', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-files-'));
  const file = path.join(dir, 'built-from.json');
  await fs.writeFile(file, '{"a.s":"1');
  assert.deepEqual(readJson(file, {}), {});
  writeJson(file, { a: 1 });
  assert.deepEqual(readJson(file, {}), { a: 1 });
  assert.deepEqual(await fs.readdir(dir), ['built-from.json']);
  assert.equal(stampOf(path.join(dir, 'gone')), '');
});

test('after a game update the old piece is shown until the new one is built', async () => {
  const r = rig({ archive: 'after' });
  r.manifest.items[RIFLE] = { slot: 'x', paint: [], files: { s: { file: 'old.000000000000.bin' } } };
  r.manifest.items[STAND_IN] = { slot: 'x', paint: [], files: { m: { file: 'u.000000000000.bin' } } };
  r.manifest.bodies.m = { file: 'body_m.lod0.000000000000.bin' };
  await r.write();
  await fs.writeFile(path.join(r.work, 'built-from.json'), JSON.stringify({ [`${RIFLE}.s`]: stampId('before'), [`${STAND_IN}.m`]: stampId('after') }));
  const set = await r.models.set([RIFLE], 'm');
  assert.ok(set.items[RIFLE], 'the old one is served');
  assert.deepEqual(r.log.pending, [], 'and does not read as missing');
  await sleep();
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`], 'only what is from before');
  await r.models.dispose();
});

test('with little memory free the builder waits instead of starting', async () => {
  const r = rig({ free: 2e9 });
  await r.models.set([RIFLE], 'm');
  for (let n = 0; n < 5; n++) r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 0);
  assert.equal(r.log.warned.length, 1, 'said once');
  assert.deepEqual(r.log.waiting, ['memory']);
  r.machine.free = 8e9;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 1);
  await r.models.dispose();
});

test('a look that only rests on a recently written log does not throw the piece at hand away', async () => {
  const r = rig();
  await r.models.set([HELMET], 'm');
  await sleep();
  // the poll says running, the judgement the builder waits by says not
  r.models.gameChanged(true);
  await sleep();
  assert.equal(r.log.aborted, 0);
  assert.equal(r.log.opened, 1);
  await r.models.dispose();
});

test('a fresh start does not wait for a game that is only a recently written log', async () => {
  let verdict = { running: true, via: 'game-log' as string | null };
  let found = false;
  let time = 0;
  const waits = buildWaits({ verdict: () => verdict, check: async () => ({ steps: [{ step: 'tasklist', ok: true, found }] }), now: () => time });
  assert.equal(waits(), true, 'until the processes were looked at');
  await sleep();
  assert.equal(waits(), false);
  // the game starts: a process is found, and from then on a written log keeps it waiting
  found = true;
  time += 31_000;
  waits();
  await sleep();
  assert.equal(waits(), true);
  found = false;
  time += 31_000;
  assert.equal(waits(), true);
  verdict = { running: false, via: null };
  assert.equal(waits(), false);
});

const OTHER = 'made_up_rifle_02';
const look = async (r: ReturnType<typeof rig>) => (r.models.gameChanged(false), await sleep());

test('the whole list: armour, backpacks and guns, no magazines or boxes', () => {
  assert.deepEqual(allGear(['made_up_rifle_01_mag', 'carryable_pistol_case', 'made_up_hat_01', RIFLE, HELMET]), [HELMET, RIFLE]);
});

test('after the yes, everything is built one piece at a time: own first, then what was seen, then the rest', async () => {
  const r = rig({ everything: [HELMET, OTHER, RIFLE], own: [RIFLE] });
  await look(r);
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`], 'the body before anything');
  await r.step();
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
  // somebody is met: what is on screen goes ahead of the list
  await r.models.set([OTHER], 'm');
  await sleep();
  assert.deepEqual(r.waiting(), [`${OTHER}.s`, `${RIFLE}.s`]);
  await r.step();
  await r.step();
  assert.deepEqual(r.waiting(), [`${HELMET}.m`]);
  assert.deepEqual(r.log.told.flat(), [OTHER], 'views hear only of what they asked for');
  await r.step();
  assert.deepEqual(r.waiting(), []);
  await r.models.dispose();
});

const MANY = ['made_up_a_rifle_01', 'made_up_b_rifle_01', 'made_up_c_rifle_01', 'made_up_d_rifle_01', 'made_up_e_rifle_01'];

test('several side by side: as many as the builder works on, none twice', async () => {
  const r = rig({ everything: MANY, atOnce: 4 });
  await look(r);
  // the builder itself builds the body before anything that is worn
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`, ...MANY.slice(0, 3).map((c) => `${c}.s`)]);
  await r.step();
  assert.deepEqual(r.waiting(), MANY.slice(0, 4).map((c) => `${c}.s`));
  await r.step();
  assert.deepEqual(r.waiting(), MANY.slice(1).map((c) => `${c}.s`), 'the next one takes the free place, none twice');
  for (let i = 0; i < 4; i++) await r.step();
  assert.deepEqual(r.waiting(), []);
  assert.deepEqual(r.log.atOnce, [4]);
  await r.models.dispose();
});

test('a helper that dies with several pieces in it: one at a time after that, and only the piece at fault is left out', async () => {
  const r = rig({ everything: MANY, atOnce: 4 });
  await look(r);
  await r.step();
  // the second of the four ends the helper: all four only know that it ended
  const all = async () => {
    r.die();
    await sleep();
    r.models.gameChanged(false);
    await sleep();
  };
  await all();
  assert.deepEqual(r.log.atOnce, [4, 1]);
  assert.equal(r.waiting().length, 4, 'none lost');
  // the first of them is built, the next ends the helper twice on its own
  await r.step();
  const bad = r.waiting()[0];
  await all();
  assert.equal(r.waiting()[0], bad, 'once more');
  await all();
  assert.ok(!r.waiting().includes(bad), 'its second death');
  assert.equal(r.log.warned.filter((m) => m.includes('ended twice')).length, 1);
  while (r.waiting().length) await r.step();
  assert.equal(r.log.built.length, 5, 'the body and the four others');
  await r.models.dispose();
});

test('paused stays paused over a restart, and goes on where it was', async () => {
  const first = rig({ everything: [HELMET, RIFLE] });
  await look(first);
  await first.step();
  await first.models.pause(true);
  await sleep();
  assert.deepEqual(first.waiting(), [], 'the piece being built is stopped too, and no other is started');
  assert.equal(first.log.aborted, 1);
  await first.models.dispose();
  const second = rig({ everything: [HELMET, RIFLE], work: first.work });
  Object.assign(second.manifest, first.manifest);
  await fs.copyFile(path.join(first.work, 'built-from.json'), path.join(first.work, 'kept.json'));
  await look(second);
  assert.deepEqual(second.waiting(), []);
  await second.models.pause(false);
  await sleep();
  assert.equal(second.waiting().length, 1, 'what is left');
  await second.models.dispose();
});

test('what cannot be built is not tried again after a restart, until the game files change', async () => {
  const first = rig({ everything: [RIFLE] });
  await look(first);
  await first.step();
  await first.step('no entity record');
  await first.models.dispose();
  const second = rig({ everything: [RIFLE], work: first.work });
  Object.assign(second.manifest, first.manifest);
  await look(second);
  assert.deepEqual(second.waiting(), []);
  second.machine.archive = 'patched';
  second.machine.writtenAt = second.machine.time;
  await look(second);
  second.machine.time += SETTLE_MS;
  await look(second);
  assert.deepEqual(second.waiting(), [`${STAND_IN}.m`]);
  await second.models.dispose();
});

test('only what the game files cannot give is named as never built', () => {
  assert.ok(neverBuilt('no entity record', RIFLE));
  assert.ok(neverBuilt('nothing to draw', RIFLE));
  assert.ok(neverBuilt(`not worn: ["${HELMET}: no such wearable item"]`, HELMET));
  assert.ok(neverBuilt(`not worn: ["${HELMET}: no Female mesh"]`, HELMET));
  assert.ok(!neverBuilt(`not worn: ["${STAND_IN}: no such wearable item"]`, HELMET), 'the figure underneath');
  assert.ok(!neverBuilt(`not worn: ["${HELMET}: no free port accepts Char_Armor_Helmet"]`, HELMET));
  assert.ok(!neverBuilt('body: nothing to draw', HELMET));
  assert.ok(!neverBuilt('helper stopped: game running', HELMET));
  assert.ok(!neverBuilt('ENOSPC: no space left on device, write', HELMET));
  assert.ok(!neverBuilt('no texture x', HELMET));
});

test('a view is told which pieces will never have a model, also after a restart; a passing fault is not one', async () => {
  const first = rig({ everything: [RIFLE, 'made_up_rifle_02'] });
  await look(first);
  await first.models.set([RIFLE, 'made_up_rifle_02'], 'm');
  await sleep();
  for (let i = 0; i < 4 && first.waiting().length; i++) {
    const cls = first.waiting()[0]!;
    await first.step(cls.startsWith(RIFLE) ? 'no entity record' : cls.startsWith('made_up_rifle_02') ? 'something broke' : undefined);
  }
  const found = await first.models.set([RIFLE, 'made_up_rifle_02'], 'm');
  assert.deepEqual(found.none, [RIFLE]);
  assert.ok(first.log.told.flat().includes(RIFLE), 'told, so that the view asks again');
  await first.models.dispose();
  const second = rig({ everything: [RIFLE], work: first.work });
  Object.assign(second.manifest, first.manifest);
  await look(second);
  assert.deepEqual((await second.models.set([RIFLE], 'm')).none, [RIFLE]);
  await sleep();
  assert.ok(!second.waiting().includes(`${RIFLE}.s`), 'not tried again');
  await second.models.dispose();
});

test('a full disk loses nothing: the piece waits and is tried again', async () => {
  const r = rig();
  await r.models.set([RIFLE], 'm');
  await sleep();
  await r.step();
  await r.step('ENOSPC: no space left on device, write');
  assert.equal((await r.models.set([RIFLE], 'm')).none, undefined);
  assert.equal(r.log.waiting.at(-1), 'disk');
  r.machine.time += PAUSES_MS[0];
  r.models.gameChanged(false);
  await sleep();
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
  await r.models.dispose();
});

const CAUSES = { disk: 'ENOSPC: no space left on device, write', update: 'os error 32: being used by another process', helper: 'spawn EPERM', memory: 'os error 14: out of memory' } as const;
for (const [kind, why] of Object.entries(CAUSES))
  test(`a ${kind} trouble fails no piece: longer pauses, at once on Try again, forgotten by a restart`, async () => {
    assert.equal(inTheWay(why), kind);
    const r = rig({ everything: [RIFLE] });
    await r.models.set([RIFLE], 'm');
    await sleep();
    await r.step();
    for (const [i, pause] of PAUSES_MS.slice(0, 3).entries()) {
      await r.step(why);
      assert.deepEqual(r.waiting(), [], 'held back');
      assert.equal(r.log.waiting.at(-1), i < 2 || kind === 'disk' ? kind : 'helper');
      r.machine.time += pause - 1;
      r.models.gameChanged(false);
      await sleep();
      assert.deepEqual(r.waiting(), [], 'not before its time');
      r.machine.time += 1;
      r.models.gameChanged(false);
      await sleep();
      assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
    }
    await r.step(why);
    r.models.retry();
    await sleep();
    assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
    await r.step(why);
    assert.equal((await r.models.set([RIFLE], 'm')).none, undefined);
    await r.models.dispose();
    const state = JSON.parse(await fs.readFile(path.join(r.work, 'queue.json'), 'utf8').catch(() => '{}'));
    assert.deepEqual(state.failed ?? {}, {});
  });

test('with little disk space left the builder waits instead of starting', async () => {
  const r = rig({ disk: 6e8 });
  await r.models.set([RIFLE], 'm');
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 0);
  assert.deepEqual(r.log.waiting, ['disk']);
  assert.equal(r.log.warned.length, 1, 'said once');
  r.machine.disk = 4e9;
  r.models.gameChanged(false);
  await sleep();
  assert.equal(r.log.opened, 1);
  await r.models.dispose();
});

const NINE = Array.from({ length: 9 }, (_, i) => `made_up_rifle_${i + 10}`);

test('begun with 2.1 GB free, the build runs to its end while it writes 900 MB', async () => {
  const r = rig({ everything: NINE, disk: 2.1e9 });
  await look(r);
  for (let i = 0; i < NINE.length + 1; i++) {
    await until(() => r.waiting().length > 0);
    await r.step();
    r.machine.disk -= 9e7;
  }
  await until(() => r.log.built.length === NINE.length + 1);
  assert.equal(r.log.waiting.includes('disk'), false);
  await r.models.dispose();
});

test('below 700 MB halfway: what is in work finishes, nothing new is begun, and it goes on by itself with room', async () => {
  const r = rig({ everything: NINE, disk: 2.1e9 });
  await look(r);
  for (let i = 0; i < 4; i++) {
    await until(() => r.waiting().length > 0);
    await r.step();
  }
  await until(() => r.waiting().length > 0);
  r.machine.disk = 6e8;
  await r.step();
  await sleep();
  assert.equal(r.log.built.length, 5, 'the piece in work was finished');
  assert.deepEqual(r.waiting(), []);
  assert.equal(r.models.waits(), 'disk');
  assert.equal(r.log.aborted, 0);
  // the look for the game that comes round every minute is all it takes
  r.machine.disk = 8e8;
  r.models.gameChanged(false);
  await until(() => r.waiting().length > 0);
  assert.equal(r.models.waits(), null);
  await r.models.dispose();
});

test('what an older builder could not build is tried again by a newer one', async () => {
  const first = rig({ everything: [RIFLE] });
  await look(first);
  await until(() => first.waiting().length > 0);
  await first.step();
  await until(() => first.waiting().length > 0);
  await first.step('no entity record');
  const file = path.join(first.work, 'queue.json');
  await until(() => fs.readFile(file, 'utf8').then((text) => `${RIFLE}.s` in JSON.parse(text).failed, () => false));
  await first.models.dispose();
  const state = JSON.parse(await fs.readFile(file, 'utf8'));
  assert.equal(state.failed[`${RIFLE}.s`], stampId('now'));
  state.failed[`${RIFLE}.s`] = stampId('now', BUILDER - 1);
  await fs.writeFile(file, JSON.stringify(state));
  const second = rig({ everything: [RIFLE], work: first.work });
  Object.assign(second.manifest, first.manifest);
  await look(second);
  await until(() => second.waiting().length > 0);
  assert.deepEqual(second.waiting(), [`${RIFLE}.s`]);
  await second.models.dispose();
});

/**
 * builder.mjs itself, with a made-up helper: `game` is what the archive's index and the database hold.
 * The helper answers as the real one does (jobs.rs: gear, values, reads, sums).
 */
async function madeUp() {
  const work = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-builder-'));
  const archive = path.join(work, 'Data.p4k');
  await fs.writeFile(archive, 'made up');
  process.env.VOIDLOG_ARCHIVE = archive;
  const game = { sums: { mesh: '1', paint: '1', other: '1' } as Record<string, string>, tint: 'red', baked: [] as string[], jobs: [] as string[] };
  let read: string[] = [];
  const manifest = { items: {} as Record<string, unknown>, bodies: {} };
  const helper = {
    started: Promise.resolve(),
    events: [],
    stopped: () => null,
    closed: new Promise<void>(() => {}),
    send: async (lines: string[]) =>
      lines.map((line) => {
        const [kind, ...rest] = line.split('\t');
        game.jobs.push(kind);
        let data: unknown;
        if (kind === 'gear') {
          const [cls, , body] = rest;
          read.push('mesh', 'paint');
          game.baked.push(cls);
          mkdirSync(path.join(work, 'models'), { recursive: true });
          writeFileSync(path.join(work, 'models', `${cls}.bin`), 'x');
          manifest.items[cls] = { files: { [body]: { file: `${cls}.bin` } } };
          writeJson(path.join(work, 'models', 'manifest.json'), manifest);
          // what was read for it comes with the piece, and its place in the order of the lists
          data = { made: {}, manifest, turn: game.baked.length, reads: read.map((name) => [name, game.sums[name]]) };
          read = [];
        }
        if (kind === 'values') data = [`tint ${game.tint}`];
        if (kind === 'sums') data = rest.map((name) => game.sums[name] ?? null);
        return { ok: true, kind, data };
      }),
    close: async () => {},
    abort: async () => {},
  };
  /** One run of the builder; `patched` as after a game update. */
  const run = async (patched = false) => {
    if (patched) await fs.appendFile(archive, '.');
    const builder = await openBuilder(work, { helper });
    game.jobs.length = 0;
    const answer = (await builder.piece({ cls: RIFLE, how: 'rigid', body: 's' })) as { made: unknown; from: Record<string, string> };
    await builder.close();
    assert.equal(answer.from[`${RIFLE}.s`], pieceStamp(stampId(stampOf(archive)), RIFLE), 'marked as built from the files there are');
    return answer;
  };
  return { work, game, run, helper, archive };
}

test('after a game update a piece whose files and values are the same is kept and marked anew', async () => {
  const b = await madeUp();
  await b.run();
  assert.equal(b.game.baked.length, 1);
  assert.equal((await b.run()).made, 'already there');
  assert.deepEqual(b.game.jobs, [], 'same game files: nothing is even asked');
  // the update touches something this piece does not take
  b.game.sums.other = '2';
  assert.equal((await b.run(true)).made, 'already there');
  assert.deepEqual(b.game.jobs, ['values', 'sums']);
  assert.equal(b.game.baked.length, 1);
});

test('after a game update a piece is built again when a file, a value or the builder differs, or a file is gone', async () => {
  const b = await madeUp();
  await b.run();
  await b.run(true);
  assert.equal(b.game.baked.length, 1, 'nothing differs');
  b.game.sums.paint = '2';
  await b.run(true);
  assert.equal(b.game.baked.length, 2, 'a file');
  b.game.tint = 'blue';
  await b.run(true);
  assert.equal(b.game.baked.length, 3, 'a tint in the database');
  delete b.game.sums.mesh;
  await b.run(true);
  assert.equal(b.game.baked.length, 4, 'gone from the archive');
  const record = path.join(b.work, 'built-from', `${RIFLE}.s.json.gz`);
  writePacked(record, { ...readPacked(record, {}), builder: BUILDER - 1 });
  await b.run(true);
  assert.equal(b.game.baked.length, 5, 'an older builder');
});

test('a gun built before skins had their own colours is looked at once, and built again only if it differs', async () => {
  const b = await madeUp();
  await b.run();
  const file = path.join(b.work, 'built-from.json');
  const before = () => writeJson(file, { [`${RIFLE}.s`]: stampId(stampOf(b.archive)) });
  before();
  assert.equal((await b.run()).made, 'already there');
  assert.deepEqual(b.game.jobs, ['values', 'sums']);
  assert.equal(b.game.baked.length, 1);
  await b.run();
  assert.deepEqual(b.game.jobs, [], 'looked at once');
  before();
  b.game.tint = 'its own';
  await b.run();
  assert.equal(b.game.baked.length, 2, 'it takes something else from the game now');
});

test('after the update guns are asked about again, what is worn is not', async () => {
  const r = rig({ archive: 'now' });
  r.manifest.items[RIFLE] = { slot: 'x', paint: [], files: { s: { file: 'old.000000000000.bin' } } };
  r.manifest.items[STAND_IN] = { slot: 'x', paint: [], files: { m: { file: 'u.000000000000.bin' } } };
  r.manifest.bodies.m = { file: 'body_m.lod0.000000000000.bin' };
  await r.write();
  await fs.writeFile(path.join(r.work, 'built-from.json'), JSON.stringify({ [`${RIFLE}.s`]: stampId('now'), [`${STAND_IN}.m`]: stampId('now') }));
  const set = await r.models.set([RIFLE], 'm');
  assert.ok(set.items[RIFLE], 'the old one is served meanwhile');
  await sleep();
  assert.deepEqual(r.waiting(), [`${RIFLE}.s`]);
  await r.models.dispose();
});

test('builder.mjs says which piece the helper died on', async () => {
  const b = await madeUp();
  let ended: Error | null = null;
  const helper = {
    ...b.helper,
    stopped: () => ended,
    send: async () => {
      ended = Error('helper ended with 134');
      throw ended;
    },
  };
  const builder = await openBuilder(b.work, { helper });
  const pieces = [RIFLE, 'made_up_rifle_02'].map((cls) => builder.piece({ cls, how: 'rigid', body: 's' }).then(() => null, (e: Error & { during?: boolean }) => !!e.during));
  assert.deepEqual(await Promise.all(pieces), [true, false]);
});

test('pause stops what is on screen too and says so; Resume goes on with it', async () => {
  const r = rig();
  await r.models.set([RIFLE], 'm');
  await sleep();
  await r.models.pause(true);
  await sleep();
  assert.deepEqual(r.waiting(), []);
  assert.deepEqual(r.log.waiting, ['paused']);
  await r.models.set([RIFLE], 'm');
  await sleep();
  assert.deepEqual(r.waiting(), [], 'asking again starts nothing');
  await r.models.pause(false);
  await sleep();
  assert.deepEqual(r.waiting().sort(), [`${STAND_IN}.m`, `${RIFLE}.s`].sort());
  assert.deepEqual(r.log.waiting, ['paused', null]);
  await r.models.dispose();
});

test('switched off nothing is built; switched on again the list goes on', async () => {
  const r = rig({ everything: [RIFLE] });
  await look(r);
  r.models.setOn(false);
  await sleep();
  assert.deepEqual(r.waiting(), []);
  await look(r);
  assert.deepEqual(r.waiting(), []);
  r.models.setOn(true);
  await sleep();
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`]);
  await r.models.dispose();
});

/** The helper crashes on the piece at hand: that one is told so, the others only that it ended. */
async function crash(r: ReturnType<typeof rig>) {
  r.die();
  await sleep();
  // the next look for the game
  r.models.gameChanged(false);
  await sleep();
}

test('a helper that dies on the second of five pieces: it gets one more try, the other four are built', async () => {
  const r = rig();
  const others = ['made_up_rifle_01', 'made_up_rifle_02', 'made_up_rifle_03'];
  await r.models.set([HELMET, ...others], 'm');
  await sleep();
  assert.equal(r.waiting().length, 5);
  await r.step();
  const second = r.waiting()[0];
  await crash(r);
  assert.equal(r.waiting()[0], second, 'first again');
  await crash(r);
  while (r.waiting().length) await r.step();
  assert.equal(r.log.built.length, 4);
  assert.ok(!r.log.built.includes(second));
  assert.ok(!r.log.waiting.includes('helper'));
  assert.deepEqual(r.log.warned, [`Gear model not built for ${second.split('.')[0]}: the builder ended twice on it`]);
  assert.deepEqual(r.log.pending, []);
  await r.models.dispose();
});

test('a helper that dies on whatever it is given is given up on, with no more than two pieces failed', async () => {
  const r = rig();
  await r.models.set([HELMET, 'made_up_rifle_01', 'made_up_rifle_02'], 'm');
  await sleep();
  for (let n = 0; n < 5; n++) await crash(r);
  assert.equal(r.log.waiting.at(-1), 'helper');
  assert.deepEqual(r.waiting(), []);
  assert.equal(r.log.warned.filter((m) => m.includes('ended twice')).length, 2);
  await r.models.dispose();
});

test('one helper that dies while it opens counts once, however many asked for something meanwhile', async () => {
  let fail: (e: Error) => void = () => {};
  let first = true;
  const r = rig({ opening: () => (first ? ((first = false), new Promise<void>((_, no) => (fail = no))) : Promise.resolve()) });
  for (const n of [1, 2, 3, 4]) {
    await r.models.set([`made_up_rifle_0${n}`], 'm');
    await sleep();
  }
  assert.equal(r.log.opened, 1);
  fail(Error('helper ended with 1'));
  await sleep(50);
  assert.equal(r.log.warned.length, 1);
  assert.ok(!r.log.waiting.includes('helper'));
  assert.equal(r.log.opened, 2);
  for (const n of [1, 2, 3, 4]) assert.ok(r.waiting().includes(`made_up_rifle_0${n}.s`));
  await r.models.end?.();
});

test('a helper that dies every time while it opens is given up after three tries; Try again gives three more', async () => {
  const r = rig({ opening: async () => { await pause(5); throw Error('helper ended with 1'); } });
  for (const n of [1, 2, 3, 4]) await r.models.set([`made_up_rifle_0${n}`], 'm');
  await until(() => r.log.waiting.at(-1) === 'helper');
  await sleep(100);
  await r.models.set([RIFLE], 'm');
  await sleep(100);
  assert.equal(r.log.opened, 3);
  r.models.retry();
  await until(() => r.log.opened === 6);
  await sleep(100);
  assert.equal(r.log.opened, 6);
  assert.equal(r.log.waiting.at(-1), 'helper');
  await r.models.dispose();
});

test('after the builder stopped three times, Try again starts it at once', async () => {
  const r = rig();
  await r.models.set([RIFLE], 'm');
  await sleep();
  for (let n = 0; n < 3; n++) {
    await r.step('helper stopped with 1');
    while (r.waiting().length) await r.step('helper stopped with 1');
    await r.models.set([RIFLE], 'm');
    await sleep();
  }
  assert.equal(r.log.waiting.at(-1), 'helper');
  assert.deepEqual(r.waiting(), []);
  r.models.retry();
  await sleep();
  assert.ok(r.waiting().length);
  await r.models.dispose();
});

test('how far everything is: counted from what is built, with the piece at hand', async () => {
  const r = rig({ everything: [HELMET, RIFLE] });
  await look(r);
  assert.deepEqual(await r.models.progress(), { done: 0, total: 3, current: STAND_IN });
  await r.step();
  await r.step('no entity record');
  const after = await r.models.progress();
  assert.equal(after!.done, 2, 'what cannot be built is dealt with');
  await r.step();
  assert.deepEqual(await r.models.progress(), { done: 3, total: 3, current: '' });
  await r.models.dispose();
});

test('your own figure comes before anybody else\'s, whoever was looked at last', async () => {
  const r = rig();
  await r.models.set([HELMET], 'f', true);
  await r.models.set([RIFLE], 'm', false);
  await sleep();
  const at = (cls: string) => r.waiting().findIndex((k) => k.startsWith(`${cls}.`));
  assert.ok(at(HELMET) >= 0 && at(RIFLE) >= 0, String(r.waiting()));
  assert.ok(at(HELMET) < at(RIFLE), String(r.waiting()));
});

test('while the buildings are read no piece is begun, not even one on screen; after it they are', async () => {
  const r = rig({ everything: [HELMET] });
  r.models.apart(true);
  await look(r);
  await r.models.set([RIFLE], 'm');
  await sleep();
  assert.deepEqual(r.waiting(), []);
  assert.equal(r.models.working(), false, 'nothing is in work, so the reading may begin');
  r.models.apart(false);
  await sleep();
  assert.ok(r.waiting().length, 'begun after the reading');
});

test('for the station builder: busy is own or on screen, waits is the reason, hold stops the list', async () => {
  const r = rig({ everything: [HELMET, RIFLE] });
  await look(r);
  await until(() => r.waiting().length > 0);
  assert.deepEqual(r.waiting(), [`${STAND_IN}.m`]);
  assert.equal(r.models.busy(), false, 'the list of everything is no reason for a station to wait');
  assert.equal(r.models.waits(), null);
  r.models.hold(true);
  await r.step();
  assert.deepEqual(r.waiting(), [], 'held: nothing of the list is started');
  // what is on screen is built all the same
  await r.models.set([RIFLE], 'm');
  await until(() => r.waiting().length > 0);
  assert.equal(r.models.busy(), true);
  await r.step();
  await until(() => !r.models.busy());
  assert.deepEqual(r.waiting(), []);
  r.models.hold(false);
  await until(() => r.waiting().length > 0);
  assert.deepEqual(r.waiting(), [`${HELMET}.m`]);
  r.game.running = true;
  assert.equal(r.models.waits(), 'game');
  await r.models.dispose();
});

test('with the one order: the other body only for what is worn around, its stand-in with it, and a place needed sooner goes first', async () => {
  let station = Infinity;
  const r = rig({ everything: [HELMET, RIFLE], around: [`${HELMET}.f`], station: () => station });
  await look(r);
  const built: string[] = [];
  for (let i = 0; i < 5; i++) {
    await until(() => r.waiting().length > 0);
    built.push(r.waiting()[0]);
    await r.step();
  }
  assert.deepEqual(built, [`${STAND_IN}.f`, `${HELMET}.f`, `${STAND_IN}.m`, `${HELMET}.m`, `${RIFLE}.s`]);
  await until(() => r.models.rank() === Infinity);
  assert.deepEqual(r.waiting(), []);
  await r.models.dispose();
  station = 3;
  const second = rig({ everything: [RIFLE], around: [], station: () => station });
  await look(second);
  assert.deepEqual(second.waiting(), [], 'the place the player is at goes first');
  station = Infinity;
  second.models.gameChanged(false);
  await until(() => second.waiting().length === 1);
  await second.models.dispose();
});

test('a reading waits for the party gear, a place wanted or not, and for nothing further off', async () => {
  let station = Infinity;
  const r = rig({ everything: [HELMET, RIFLE], around: [`${HELMET}.f`], station: () => station });
  station = 3;
  await look(r);
  assert.deepEqual(r.waiting(), [], 'the place goes first as long as nothing reads');
  const built: string[] = [];
  // as a reading does: owed gear first, then what is in work
  while ((await r.models.owed()) || r.models.working()) {
    await sleep();
    built.push(r.waiting()[0]);
    await r.step();
  }
  assert.deepEqual(built, [`${STAND_IN}.f`, `${HELMET}.f`]);
  assert.deepEqual(r.waiting(), [], 'the rest is not waited for');
  await r.models.dispose();
});

test('the game started again within half a minute of a check that found none: the builder waits at once', async () => {
  let time = 1e9;
  let verdict = { running: true, via: 'game-log' };
  const waits = buildWaits({ verdict: () => verdict, check: async () => ({ steps: [{ step: 'tasklist', ok: true, found: false }] }), now: () => time });
  waits();
  await sleep();
  assert.equal(waits(), false);
  verdict = { running: false, via: '' };
  time += 5_000;
  assert.equal(waits(), false);
  verdict = { running: true, via: 'game-log' };
  time += 5_000;
  assert.equal(waits(), true);
});

test('a log that was just written and is no longer: no wait while no game process was ever seen', async () => {
  let time = 1e9;
  let verdict = { running: true, via: 'game-log' };
  const waits = buildWaits({ verdict: () => verdict, check: async () => ({ steps: [{ step: 'tasklist', ok: true, found: false }] }), now: () => time });
  waits();
  await sleep();
  assert.equal(waits(), false);
  // the watcher keeps its last yes for a minute after the log goes quiet
  verdict = { running: true, via: 'cached' };
  time += 5_000;
  assert.equal(waits(), false);
  verdict = { running: true, via: 'game-log' };
  assert.equal(waits(), false, 'and a later written log is still looked into');
});
