/** The male/female choice: kept on this PC and with the account, sent beside the gear, drawn per person. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createApp, effectScope, ref } from 'vue';
import { bodyChoiceStore, type Choice } from '../../electron/modules/body-choice';
import { SELF_BODY, selfBody, useBodyOf, useSelfIds } from '../../src/telemetry/cams/self-body';
import { bodyOf, kitFromGear, liveGear } from '../../shared/telemetry/live-gear';
import { gearQueue } from '../../electron/modules/gear-queue';

/** One server for several PCs, keeping the newest choice of each account, as the real one does. */
function server() {
  const accounts = new Map<string, Choice>();
  const s = { accounts, up: true, old: false, offered: [] as Array<Choice | undefined> };
  const as = (user: () => string | null) => async (choice?: Choice) => {
    if (!s.up) throw new Error('offline');
    if (s.old) return null; // 404
    const id = user()!;
    if (choice) s.offered.push(choice);
    const kept = accounts.get(id);
    if (choice && (!kept || Date.parse(choice.at) > Date.parse(kept.at))) accounts.set(id, choice);
    return accounts.get(id) ?? { body: null, at: null };
  };
  return Object.assign(s, { as });
}

let clock = Date.parse('2026-12-26T10:00:00Z');
async function pc(s: ReturnType<typeof server>, user: string | null = 'ava', dir?: string) {
  const at = dir ?? (await fs.mkdtemp(path.join(os.tmpdir(), 'vl-body-')));
  const who = { id: user };
  const told: Array<string | null> = [];
  const store = bodyChoiceStore({ file: path.join(at, 'figure-body.json'), userId: () => who.id, account: s.as(() => who.id), changed: (b) => void told.push(b), now: () => (clock += 1000) });
  return { store, who, told, dir: at };
}

test('chosen once, the same on another PC and after a reinstall', async () => {
  const s = server();
  const a = await pc(s);
  assert.equal(a.store.current(), null);
  assert.equal(a.store.chosen(), undefined, 'never chose: nothing is sent');
  await a.store.choose('f');
  const b = await pc(s);
  await b.store.sync();
  assert.equal(b.store.current(), 'f');
  assert.equal(b.store.chosen(), 'f');
  assert.deepEqual(b.told, ['f']);
  await a.store.choose('nonsense');
  assert.equal(a.store.current(), 'f');
});

test('the newest choice wins, also one made offline', async () => {
  const s = server();
  const a = await pc(s);
  const b = await pc(s);
  s.up = false;
  await a.store.choose('f'); // older, offline
  s.up = true;
  await b.store.choose('m'); // newer
  await a.store.sync();
  assert.equal(a.store.current(), 'm');
  s.up = false;
  await a.store.choose('f'); // newer than the account's now
  assert.equal(a.store.current(), 'f');
  s.up = true;
  await a.store.sync();
  assert.equal(s.accounts.get('ava')!.body, 'f');
  // and it is still there after a restart
  const again = await pc(s, 'ava', a.dir);
  assert.equal(again.store.current(), 'f');
});

test('a PC whose clock is wrong: a click still counts, and the account’s time is taken over', async () => {
  const s = server();
  s.accounts.set('ava', { body: 'm', at: '2026-12-27T00:00:00.000Z' });
  const behind = await pc(s);
  await behind.store.sync();
  await behind.store.choose('f');
  assert.equal(behind.store.current(), 'f');
  assert.equal(s.accounts.get('ava')!.body, 'f');
  // ahead: the server cuts the time to its own, and this PC keeps that one, so it does not offer the future again
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-body-'));
  const sent: string[] = [];
  const ahead = bodyChoiceStore({
    file: path.join(dir, 'b.json'),
    userId: () => 'ava',
    account: async (c) => (c && sent.push(c.at), { body: 'f', at: '2026-12-26T10:00:00.000Z' }),
    changed: () => {},
    now: () => Date.parse('2099-01-01T00:00:00Z'),
  });
  await ahead.choose('f');
  await ahead.sync();
  assert.deepEqual(sent, ['2099-01-01T00:00:00.000Z', '2026-12-26T10:00:00.000Z']);
});

test('a click before anything was read, on a PC that is behind: offered once more, and the switch stays', async () => {
  const s = server();
  s.accounts.set('ava', { body: 'm', at: '2026-12-27T00:00:00.000Z' });
  const behind = await pc(s);
  await behind.store.choose('f'); // nothing known of the account yet
  assert.equal(behind.store.current(), 'f');
  assert.deepEqual(s.accounts.get('ava'), { body: 'f', at: '2026-12-27T00:00:00.001Z' });
  assert.equal(s.offered.length, 2);
  assert.deepEqual(behind.told, ['f'], 'never jumps back');
  // not a click: the first read after a sign-in keeps "newest wins"
  const other = await pc(s, null);
  await other.store.choose('m');
  other.who.id = 'ava';
  await other.store.sync();
  assert.equal(other.store.current(), 'f');
  assert.equal(s.accounts.get('ava')!.body, 'f');
});

test('chosen signed out: goes with whoever signs in next; another account never gets it', async () => {
  const s = server();
  const a = await pc(s, null);
  await a.store.choose('f');
  assert.equal(a.store.current(), 'f');
  assert.equal(s.accounts.size, 0);
  a.who.id = 'ava';
  await a.store.sync();
  assert.equal(s.accounts.get('ava')!.body, 'f');
  a.who.id = null;
  await a.store.sync();
  assert.equal(a.store.current(), 'f', 'signed out it looks as before');
  a.who.id = 'bo';
  await a.store.sync();
  assert.equal(a.store.current(), null);
  assert.equal(a.store.chosen(), undefined);
  assert.equal(s.accounts.has('bo'), false);
});

test('a choice from before the update is taken over, and never beats a later one', async () => {
  const s = server();
  const a = await pc(s);
  await a.store.takeOld('f');
  assert.equal(s.accounts.get('ava')!.body, 'f');
  const b = await pc(s);
  await b.store.choose('m');
  const c = await pc(s);
  await c.store.takeOld('f');
  assert.equal(c.store.current(), 'm', 'the account had a newer one');
  await c.store.takeOld('f');
  assert.equal(c.store.current(), 'm', 'only while nothing is known');
});

test('an old server: everything works as before, and the choice goes once it can', async () => {
  const s = server();
  s.old = true;
  const a = await pc(s);
  await a.store.choose('f');
  assert.equal(a.store.current(), 'f');
  assert.equal(a.store.chosen(), 'f');
  s.old = false;
  await a.store.sync();
  assert.equal(s.accounts.get('ava')!.body, 'f');
});

test('a click while an answer is on its way is not undone by it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-body-'));
  let answer: (v: unknown) => void = () => {};
  let calls = 0;
  const store = bodyChoiceStore({
    file: path.join(dir, 'b.json'),
    userId: () => 'ava',
    account: (c) => (calls++ ? Promise.resolve(c ?? null) : new Promise((done) => (answer = done as (v: unknown) => void))),
    changed: () => {},
    now: () => (clock += 1000),
  });
  const first = store.sync();
  await new Promise((r) => setTimeout(r));
  const second = store.choose('f');
  answer({ body: 'm', at: '2026-12-01T00:00:00.000Z' });
  await Promise.all([first, second]);
  assert.equal(store.current(), 'f');
});

const KIT = { slots: { core: { cls: 'x_core_01', name: 'x', lost: false } }, helmetAt: 'head', handFrom: null, lost: false, fullAt: null, injuries: {} } as never;

test('sent beside the gear only when chosen, never alone', () => {
  assert.equal(liveGear(KIT)!.body, undefined);
  assert.equal(liveGear(KIT, 'f')!.body, 'f');
  assert.equal(liveGear({ slots: {}, injuries: {} } as never, 'f'), undefined);
});

test('each person is drawn with their own body, whoever looks', () => {
  for (const viewer of ['m', 'f'] as const) {
    const mine = liveGear(KIT, viewer)!;
    const theirs = liveGear(KIT, viewer === 'm' ? 'f' : 'm')!;
    assert.equal(bodyOf(mine), viewer);
    assert.equal(bodyOf(theirs), viewer === 'm' ? 'f' : 'm');
  }
  // no choice known (an older app), or nonsense from somebody else's: male
  for (const gear of [liveGear(KIT), undefined, null, 'f', { body: 'x' }, { slots: {} }]) assert.equal(bodyOf(gear), 'm');
  assert.ok(kitFromGear(liveGear(KIT, 'f'), () => ''));
  assert.equal(kitFromGear({ slots: {}, body: 'f' }, () => ''), undefined, 'a body alone draws nothing');
});

test('your own card without gear has your body, wherever it stands; nobody else’s does', () => {
  const body = ref<'m' | 'f'>('f');
  const app = createApp({});
  const me = selfBody(body);
  app.provide(SELF_BODY, me);
  const wall = effectScope();
  const drawn = app.runWithContext(() => ({
    mine: wall.run(() => useBodyOf(() => ({ id: 'ava-in-party' })))!,
    crew: useBodyOf(() => ({ id: 'ava', self: true })),
    other: useBodyOf(() => ({ id: 'bo' })),
    geared: useBodyOf(() => ({ id: 'ava-in-party', gear: { slots: {}, body: 'm' } })),
  }));
  assert.equal(drawn.mine.value, 'm', 'nobody has said yet which card is yours');
  const second = effectScope();
  app.runWithContext(() => second.run(() => useSelfIds(() => ['ava', 'ava-in-party'])));
  assert.equal(drawn.mine.value, 'f');
  assert.equal(drawn.crew.value, 'f');
  assert.equal(drawn.other.value, 'm');
  assert.equal(drawn.geared.value, 'm', 'what the gear says goes first');
  body.value = 'm';
  assert.equal(drawn.crew.value, 'm');
  second.stop();
  assert.equal(me.ids.size, 0);
});

test('looking at somebody does not move the background build to their body', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-body-'));
  const q = gearQueue(path.join(dir, 'queue.json'));
  await q.asked(['a_core_01'], ['a_core_01'], 'f');
  assert.equal(q.state.body, 'f');
  await q.asked(['a_core_01'], ['a_core_01'], 'm', false); // somebody in the same chest piece
  assert.equal(q.state.body, 'f');
  await q.settled();
  assert.ok(readFileSync(path.join(dir, 'queue.json'), 'utf8').includes('"body":"f"'));
});
