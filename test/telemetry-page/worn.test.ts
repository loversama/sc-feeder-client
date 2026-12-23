import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { LastWornStore } from '../../electron/modules/last-worn';
import { ONLY_PLAYER, wornFromBackups } from '../../electron/modules/worn-backups';
import type { LiveKit } from '../../electron/modules/kit-store';
import { kitFromGear, liveGear } from '../../shared/telemetry/live-gear';
import { injuryRows, wornLabel } from '../../src/telemetry/widgets/gear-format';

const item = (cls: string) => ({ cls, name: cls, lost: false });
const KIT: LiveKit = {
  slots: { helmet: item('helmet_a'), core: item('core_a'), sidearm: null, hand: item('pistol_a') },
  helmetAt: 'belt', handFrom: 'sidearm', lost: false, fullAt: null, injuries: { armL: { tier: 2, at: '2026-01-01T10:00:00Z' } },
};

test("another player's gear reads back as it was on their page, without any time", () => {
  const theirs = kitFromGear(liveGear(KIT), (c) => c.toUpperCase())!;
  assert.deepEqual(Object.fromEntries(Object.entries(theirs.slots).map(([s, i]) => [s, i && i.cls])), { helmet: 'helmet_a', core: 'core_a', sidearm: null, hand: 'pistol_a' });
  assert.equal(theirs.slots.core!.name, 'CORE_A');
  assert.deepEqual([theirs.helmetAt, theirs.handFrom], ['belt', 'sidearm']);
  assert.deepEqual(injuryRows(theirs.injuries, Date.now()).map((r) => [r.part, r.tier, r.when]), [['armL', 2, '']]);
});

test('what makes no sense in their gear is left out', () => {
  const name = (c: string) => c;
  for (const raw of [undefined, null, 'x', 7, {}, { slots: {} }, { slots: { core: 12 } }, { slots: { core: 'core_600000000001' } }, { injuries: { wing: 1 } }]) assert.equal(kitFromGear(raw, name), undefined, JSON.stringify(raw));
  // a hurt limb with nothing worn known is kept
  assert.deepEqual(kitFromGear(liveGear({ ...KIT, slots: {}, injuries: { armL: { tier: 2, at: '' } } }), name)!.injuries, { armL: { tier: 2, at: '' } });
  const some = kitFromGear({ slots: { core: 'core_a', tail: 'core_b' }, hand: 'legs', helmetAt: 'moon', injuries: { head: 9, wing: 1, torso: 3 } }, name)!;
  assert.deepEqual(Object.keys(some.slots), ['core']);
  assert.deepEqual([some.helmetAt, some.handFrom, Object.keys(some.injuries)], ['head', null, ['torso']]);
});

const store = () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'worn-')), 'last-worn.json');
  const clock = { now: 1000 };
  return { file, clock, worn: new LastWornStore(file, () => clock.now) };
};

test('the gear last worn is kept, without how you were then', () => {
  const { worn } = store();
  assert.equal(worn.get('a'), null);
  worn.save('a', KIT, 500);
  assert.equal(worn.get('a')!.at, 500);
  assert.equal(worn.get('a')!.kit.slots.core!.cls, 'core_a');
  assert.deepEqual(worn.get('a')!.kit.injuries, {});
  // a new session that has not named anything yet keeps what there was
  worn.save('a', { ...KIT, slots: {} }, 600);
  assert.equal(worn.get('a')!.at, 500);
});

test('signed out, or started without a network, it is not shown and not lost', () => {
  const { worn } = store();
  worn.save('a', KIT, 500);
  assert.equal(worn.get(null), null);
  worn.save(null, { ...KIT, slots: { core: item('core_of_nobody') } }, 800);
  assert.equal(worn.get('a')!.kit.slots.core!.cls, 'core_a');
});

test('a different account empties it, and the log from before it is not theirs', () => {
  const { worn, clock, file } = store();
  worn.save('a', KIT, 500);
  clock.now = 2000;
  assert.equal(worn.get('b'), null);
  assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /core_a/);
  worn.save('b', KIT, 1500);
  assert.equal(worn.get('b'), null);
  worn.save('b', KIT, 2500);
  assert.equal(worn.get('b')!.at, 2500);
  assert.equal(worn.get('a'), null);
});

test('never signed in: it is yours, and goes to the account you sign in with', () => {
  const { worn } = store();
  worn.save(null, KIT, 500);
  assert.equal(worn.get(null)!.at, 500);
  assert.equal(worn.get('a')!.at, 500);
  assert.equal(worn.get(null), null);
});

test('the label says the day only when it was not today', () => {
  const now = new Date(2026, 11, 22, 20, 0).getTime();
  assert.equal(wornLabel(new Date(2026, 11, 22, 19, 41).getTime(), now), 'Last worn 19:41');
  assert.equal(wornLabel(new Date(2026, 11, 21, 9, 5).getTime(), now), 'Last worn Dec 21, 09:05');
});

// invented logs
const at = '<2026-01-01T10:00:00.000Z>';
const attach = (cls: string, port: string, n: number) => `${at} [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_60000000000${n}, ${cls}, 60000000000${n}] Status[persistent] Port[${port}] Elapsed[1.0]`;
const session = (player: string, ...gear: Array<[string, string]>) =>
  [`${at} [Notice] <AccountLoginCharacterStatus_Character> Character: geid 100000000001 - accountId 1 - name ${player} - state STATE_CURRENT`,
    `${at} Loading GameModeRecord='SC_Default' with EGameModeId='SC_Default'`, ...gear.map(([c, p], i) => attach(c, p, i + 1)),
    `${at} Loading GameModeRecord='SC_Frontend' with EGameModeId='SC_Frontend'`].join('\r\n') + '\r\n';

test('gear from the older logs: the newest that names more than an undersuit, of this player only', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'logs-'));
  const dir = path.join(root, 'logbackups');
  fs.mkdirSync(dir);
  const write = (name: string, text: string, day: number) => {
    fs.writeFileSync(path.join(dir, name), text);
    fs.utimesSync(path.join(dir, name), new Date(2026, 0, day), new Date(2026, 0, day));
  };
  const live = path.join(root, 'Game.log');
  assert.equal(await wornFromBackups(path.join(root, 'none', 'Game.log'), null, String), null);
  write('Game Build(1) 01.log', session('Test_Pilot', ['old_core', 'Armor_Torso']), 1);
  write('Game Build(1) 02.log', session('Test_Pilot', ['new_core', 'Armor_Torso'], ['new_rifle', 'wep_stocked_2']), 2);
  write('Game Build(1) 03.log', session('Test_Pilot', ['some_undersuit', 'Armor_Undersuit']), 3);
  write('Game Build(1) 04.log', session('Somebody_Else', ['their_core', 'Armor_Torso']), 4);
  write('PSOCacheGen Build(1).log', session('Test_Pilot', ['not_core', 'Armor_Torso']), 5);
  const found = (await wornFromBackups(live, 'test_pilot', (c) => c.toUpperCase()))!;
  assert.equal(found.at, new Date(2026, 0, 2).getTime());
  assert.equal(found.kit.slots.core!.name, 'NEW_CORE');
  assert.equal(found.kit.slots.primary1!.cls, 'new_rifle');
  assert.equal(await wornFromBackups(live, 'Nobody_Here', String), null);
  assert.equal((await wornFromBackups(live, null, String))!.kit.slots.core!.cls, 'their_core');
  // signed in without a game name: two players in the logs, so nothing
  assert.equal(await wornFromBackups(live, ONLY_PLAYER, String), null);
  fs.rmSync(path.join(dir, 'Game Build(1) 04.log'));
  assert.equal((await wornFromBackups(live, ONLY_PLAYER, String))!.kit.slots.core!.cls, 'new_core');
});

test('a log that names this player counts though it is older than the account change', () => {
  const { worn, clock } = store();
  worn.save('a', KIT, 500);
  clock.now = 2000;
  worn.save('b', KIT, 100, true);
  assert.equal(worn.get('b')!.at, 100);
});
