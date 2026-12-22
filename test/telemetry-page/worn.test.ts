import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { LastWornStore } from '../../electron/modules/last-worn';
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
  for (const raw of [undefined, null, 'x', 7, {}, { slots: {} }, { slots: { core: 12 } }, { slots: { core: 'core_600000000001' } }, { injuries: { head: 1 } }]) assert.equal(kitFromGear(raw, name), undefined, JSON.stringify(raw));
  const some = kitFromGear({ slots: { core: 'core_a', tail: 'core_b' }, hand: 'legs', helmetAt: 'moon', injuries: { head: 9, wing: 1, torso: 3 } }, name)!;
  assert.deepEqual(Object.keys(some.slots), ['core']);
  assert.deepEqual([some.helmetAt, some.handFrom, Object.keys(some.injuries)], ['head', null, ['torso']]);
});

test('the gear last worn: kept for one account, gone when it changes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'worn-'));
  let now = 1000;
  const store = new LastWornStore(path.join(dir, 'last-worn.json'), () => now);
  assert.equal(store.get('a'), null);
  store.save('a', KIT, 500);
  assert.equal(store.get('a')!.at, 500);
  assert.equal(store.get('a')!.kit.slots.core!.cls, 'core_a');
  assert.deepEqual(store.get('a')!.kit.injuries, {}, 'how you were then says nothing about now');
  assert.equal(store.get('b'), null);
  // a new session that has not named anything yet keeps what there was
  store.save('a', { ...KIT, slots: {} }, 600);
  assert.equal(store.get('a')!.at, 500);
  now = 2000;
  store.clear();
  assert.equal(store.get('a'), null);
  assert.doesNotMatch(fs.readFileSync(path.join(dir, 'last-worn.json'), 'utf8'), /core_a/);
  // the log on this PC is still the old account's: not kept for the next one
  store.save('b', KIT, 1500);
  assert.equal(store.get('b'), null);
  store.save('b', KIT, 2500);
  assert.equal(store.get('b')!.at, 2500);
});

test('the label says the day only when it was not today', () => {
  const now = new Date(2026, 11, 22, 20, 0).getTime();
  assert.equal(wornLabel(new Date(2026, 11, 22, 19, 41).getTime(), now), 'Last worn 19:41');
  assert.equal(wornLabel(new Date(2026, 11, 21, 9, 5).getTime(), now), 'Last worn Dec 21, 09:05');
});
