import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { KitStore } from '../../electron/modules/kit-store';

const at = (s: number) => `<2031-03-04T10:00:${String(s).padStart(2, '0')}.000Z>`;
const started = (s: number) => `${at(s)} Log started\n`;
const mode = `${at(1)} Loading GameModeRecord='SC_Default'\n`;
const wear = (s: number, cls: string, id: number, port: string) =>
  `${at(s)} [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_${id}, ${cls}, ${id}] Status[persistent] Port[${port}] Elapsed[1.000000]\n`;
const nameOf = (cls: string) => `Name of ${cls}`;

function setup(pollMs = 60_000) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  const log = path.join(dir, 'Game.log');
  const store = new KitStore(nameOf, pollMs);
  const seen: unknown[] = [];
  store.onChange((k) => seen.push(k));
  return { dir, log, store, seen, done: () => { store.stop(); fs.rmSync(dir, { recursive: true, force: true }); } };
}
const cls = (store: KitStore, slot: 'core' | 'arms') => store.kit.slots[slot]?.cls;

test('reads the log from its start and gives names, not ids', async () => {
  const m = setup();
  fs.writeFileSync(m.log, started(0) + mode + wear(2, 'test_core', 1, 'Armor_Torso'));
  await m.store.follow(m.log);
  assert.deepEqual(m.store.kit.slots.core, { cls: 'test_core', name: 'Name of test_core', lost: false });
  assert.equal(m.seen.length, 1);
  await m.store.poll();
  assert.equal(m.seen.length, 1, 'nothing new, nothing said');
  m.done();
});

test('a line still being written is read when its end arrives', async () => {
  const m = setup();
  const line = wear(2, 'test_core', 1, 'Armor_Torso');
  fs.writeFileSync(m.log, started(0) + mode + line.slice(0, 80));
  await m.store.follow(m.log);
  assert.equal(cls(m.store, 'core'), undefined);
  fs.appendFileSync(m.log, line.slice(80));
  await m.store.poll();
  assert.equal(cls(m.store, 'core'), 'test_core');
  m.done();
});

test('a new log in its place starts over, also when it is longer', async () => {
  const m = setup();
  fs.writeFileSync(m.log, started(0) + mode + wear(2, 'test_core', 1, 'Armor_Torso'));
  await m.store.follow(m.log);
  fs.writeFileSync(m.log, started(30) + mode + wear(31, 'test_arms', 2, 'Armor_Arms') + 'x'.repeat(600) + '\n');
  await m.store.poll();
  assert.deepEqual([cls(m.store, 'core'), cls(m.store, 'arms')], [undefined, 'test_arms']);
  fs.writeFileSync(m.log, started(40));
  await m.store.poll();
  assert.deepEqual(m.store.kit.slots, {});
  m.done();
});

test('another channel, a missing log and stop: not known', async () => {
  const m = setup();
  fs.writeFileSync(m.log, started(0) + mode + wear(2, 'test_core', 1, 'Armor_Torso'));
  await m.store.follow(m.log);
  await m.store.follow(path.join(m.dir, 'none', 'Game.log'));
  assert.deepEqual(m.store.kit.slots, {});
  await m.store.follow(m.log);
  fs.rmSync(m.log);
  await m.store.poll();
  assert.deepEqual(m.store.kit.slots, {});
  m.store.stop();
  assert.deepEqual(m.store.kit.slots, {});
  m.done();
});

test('a change arrives within a second while the game keeps writing', async () => {
  const m = setup(500);
  fs.writeFileSync(m.log, started(0) + mode);
  await m.store.follow(m.log);
  const noise = setInterval(() => fs.appendFileSync(m.log, `${at(3)} noise\n`), 50);
  try {
    await new Promise((r) => setTimeout(r, 700));
    const written = Date.now();
    const arrived = new Promise<number>((resolve) => m.store.onChange(() => resolve(Date.now() - written)));
    fs.appendFileSync(m.log, wear(4, 'test_core', 1, 'Armor_Torso'));
    const ms = await arrived;
    assert.ok(ms < 1000, `${ms} ms`);
  } finally {
    clearInterval(noise);
    m.done();
  }
});

test('injuries come with the kit, clear on the player’s death and run out without new lines', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2031-03-04T10:00:10.000Z') });
  const m = setup();
  const hurt = `${at(5)} [Notice] <SHUDEvent_OnNotification> Added notification "Minor Injury Detected - Head - Tier 3 Treatment Required : " [7] to queue.\n`;
  fs.writeFileSync(m.log, started(0) + mode + wear(2, 'test_body', 9, 'Body_ItemPort') + hurt);
  await m.store.follow(m.log);
  assert.equal(m.store.kit.injuries.head?.tier, 3);
  t.mock.timers.setTime(Date.parse('2031-03-04T11:06:00.000Z'));
  await m.store.poll();
  assert.deepEqual(m.store.kit.injuries, {});
  t.mock.timers.setTime(Date.parse('2031-03-04T10:00:10.000Z'));
  await m.store.poll();
  assert.equal(m.store.kit.injuries.head?.tier, 3);
  fs.appendFileSync(m.log, `${at(6)} [Notice] <Adding non kept item [CSCActorCorpseUtils::PopulateItemPortForItemRecoveryEntitlement]> Item 'test_body_9 - Class(test_body) - x', Recorded data is: Port Name 'Body_ItemPort', x\n`);
  await m.store.poll();
  assert.deepEqual(m.store.kit.injuries, {});
  m.done();
});

/** A log big enough to be read in several pieces, and a reader that counts what it is given. */
function big() {
  const m = setup();
  const LINES = 100_000;
  fs.writeFileSync(m.log, Array.from({ length: LINES }, (_, i) => `${at(0)} filler ${i} ${'x'.repeat(100)}\n`).join(''));
  const got = { seen: new Set<string>(), twice: 0 };
  const reader = (m.store as unknown as { reader: { line(l: string): void; reset(): void } }).reader;
  reader.line = (l) => { const id = l.split(' ')[2]; if (got.seen.has(id)) got.twice++; got.seen.add(id); };
  reader.reset = () => { got.seen.clear(); got.twice = 0; };
  return { ...m, got, LINES };
}
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('following the same log again during a read: every line once', async () => {
  const m = big();
  for (let ms = 0; ms < 30; ms += 2) {
    void m.store.follow(m.log);
    await pause(ms);
    await m.store.follow(m.log);
    await m.store.poll();
    assert.deepEqual([m.got.seen.size, m.got.twice], [m.LINES, 0], `second follow after ${ms} ms`);
  }
  m.done();
});

test('stop() during a read: nothing is added after it', async () => {
  const m = big();
  for (let ms = 0; ms < 30; ms += 2) {
    const reading = m.store.follow(m.log);
    await pause(ms);
    m.store.stop();
    await reading;
    assert.equal(m.got.seen.size, 0, `stop after ${ms} ms`);
  }
  m.done();
});

test('the telemetry maximum health keeps and clears injuries', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kit-'));
  const log = path.join(dir, 'Game.log');
  const noted: string[] = [];
  let clock = Date.parse('2031-03-04T10:00:05.000Z');
  const store = new KitStore(nameOf, 60_000, (line) => noted.push(line), () => clock);
  fs.writeFileSync(log, `${started(0)}${mode}${at(2)} [Notice] <SHUDEvent_OnNotification> Added notification "Moderate Injury Detected - Left arm - Tier 2 (Test hint): " [3]\n`);
  await store.follow(log);
  store.health(95);
  clock += 20_000;
  store.health(90);
  assert.equal(noted.length, 0);
  clock += 20_000;
  store.health(90);
  assert.equal(noted.length, 1);
  assert.deepEqual(Object.keys(store.kit.injuries), ['armL']);
  store.health(100);
  clock += 5000;
  store.health(100);
  assert.deepEqual(store.kit.injuries, {});
  store.stop();
  fs.rmSync(dir, { recursive: true, force: true });
});
