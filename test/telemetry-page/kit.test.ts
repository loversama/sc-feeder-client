import { test } from 'node:test';
import assert from 'node:assert/strict';
import { kitCompact, KitReader, KIT_SLOTS, type Kit, type KitSlot } from '../../shared/telemetry/kit';
import v410 from './fixtures/kit-4-10.txt';
import v500 from './fixtures/kit-5-0.txt';

/** Every name and id in the fixtures is made up; the line shapes are the game's. */
const sections = (text: string) =>
  text.split(/^# /m).filter(Boolean).map((part) => {
    const [name, ...lines] = part.split('\n');
    return { name, lines: lines.filter(Boolean) };
  });
const worn = (kit: Kit): Partial<Record<KitSlot, string | null>> =>
  Object.fromEntries(Object.entries(kit.slots).map(([slot, item]) => [slot, item?.cls ?? null]));
const lost = (kit: Kit) => KIT_SLOTS.filter((s) => kit.slots[s]?.lost);

const FULL = {
  helmet: 'test_helmet_01', core: 'test_heavy_core_01', arms: 'test_heavy_arms_01', legs: 'test_heavy_legs_01', undersuit: 'test_undersuit_01',
  backpack: 'test_backpack_01', primary1: 'test_rifle_ballistic_01', primary2: 'test_sniper_ballistic_01', sidearm: 'test_pistol_energy_01',
  gadget: 'test_multitool_01', hand: null,
};

for (const [version, text] of [['4.10', v410], ['5.0', v500]] as const) {
  /** Reads the fixture up to the end of a section, in one go from the session's start. */
  const upTo = (name: string) => {
    const reader = new KitReader();
    for (const s of sections(text)) {
      s.lines.forEach((l) => reader.line(l));
      if (s.name === name) return reader.kit;
    }
    throw new Error(`no section ${name}`);
  };

  test(`${version}: the menu's suit and placeholder lines say nothing`, () => {
    for (const name of ['menu', 'local']) assert.deepEqual(upTo(name), { slots: {}, helmetAt: 'head', handFrom: null, lost: false, fullAt: null });
  });

  test(`${version}: a full list fills every slot, a later line only its own`, () => {
    assert.deepEqual(worn(upTo('full')), FULL);
    assert.ok(upTo('full').fullAt);
    assert.deepEqual(worn(upTo('swap')), { ...FULL, core: 'test_light_core_01' });
  });

  test(`${version}: the helmet on the belt, in the hand and on again`, () => {
    for (const [name, at] of [['helmet-belt', 'belt'], ['helmet-hand', 'hand'], ['helmet-on', 'head']] as const) {
      assert.equal(upTo(name).helmetAt, at, name);
      assert.equal(upTo(name).slots.helmet?.cls, 'test_helmet_01', name);
    }
  });

  test(`${version}: a gun leaves its place for the hand and goes back`, () => {
    const drawn = upTo('draw');
    assert.equal(drawn.slots.hand?.cls, 'test_rifle_ballistic_01');
    assert.equal(drawn.slots.primary1, null);
    assert.equal(drawn.handFrom, 'primary1');
    assert.equal(upTo('holster').handFrom, null);
    assert.equal(upTo('holster').slots.hand, null);
    assert.equal(upTo('holster').slots.primary1?.cls, 'test_rifle_ballistic_01');
  });

  test(`${version}: where the gun in hand came from`, () => {
    const at = (s: number) => `<2031-03-04T11:00:${String(s).padStart(2, '0')}.000Z> [Notice]`;
    const att = (s: number, cls: string, id: number, port: string) =>
      `${at(s)} <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_${id}, ${cls}, ${id}] Status[persistent] Port[${port}] Elapsed[1.000000]`;
    const reader = new KitReader();
    const feed = (...lines: string[]) => { lines.forEach((l) => reader.line(l)); return reader.kit; };
    feed(`${at(0)} Loading GameModeRecord='SC_Default'`, att(1, 'test_rifle_ballistic_01', 1, 'wep_stocked_2'));
    assert.equal(feed(att(3, 'test_rifle_ballistic_01', 1, 'weapon_attach_hand_right')).handFrom, 'primary1');
    assert.equal(feed(att(5, 'test_rifle_ballistic_01', 1, 'weapon_attach_hand_right')).handFrom, 'primary1', 'said twice');
    // Another gun takes the empty place: it is no longer the drawn one's.
    assert.equal(feed(att(7, 'test_smg_energy_01', 2, 'wep_stocked_2')).handFrom, null);
    assert.equal(feed(att(9, 'test_pistol_energy_01', 3, 'weapon_attach_hand_right')).handFrom, null, 'picked straight up');
    assert.equal(feed(att(11, 'test_smg_energy_01', 2, 'weapon_attach_hand_right')).handFrom, 'primary1');
    const stored = feed(`${at(13)} <StoreItem> Request[1] store 'test_smg_energy_01_2' [2] by 'Test_Pilot' [1]`);
    assert.deepEqual([stored.slots.hand, stored.handFrom], [null, null]);
    feed(att(15, 'test_rifle_ballistic_01', 1, 'wep_stocked_3'), att(17, 'test_rifle_ballistic_01', 1, 'weapon_attach_hand_right'));
    assert.equal(reader.kit.handFrom, 'primary2');
    assert.equal(feed(att(20, 'body_01_noMagicPocket', 4, 'Body_ItemPort')).handFrom, null, 'a full list');
  });

  test(`${version}: food, drink, a MedPen or a tool in hand shows nothing in hand`, () => {
    for (const name of ['food', 'drink', 'medpen', 'tool']) assert.equal(upTo(name).slots.hand, null, name);
    assert.equal(upTo('tool').slots.gadget, null);
    assert.equal(upTo('tool-back').slots.gadget?.cls, 'test_multitool_01');
  });

  test(`${version}: storing a known item empties its slot, an unknown id does nothing`, () => {
    assert.equal(upTo('store').slots.backpack, null);
    assert.deepEqual(upTo('store-unknown'), upTo('store'));
  });

  test(`${version}: fifteen lines without the body change only what they name`, () => {
    const before = worn(upTo('store'));
    assert.deepEqual(worn(upTo('partial')), { ...before, arms: 'test_medium_arms_01', legs: 'test_medium_legs_01' });
  });

  test(`${version}: somebody else's body changes nothing, even wearing an item the player had; one's own marks what it names`, () => {
    assert.deepEqual(upTo('foreign-body'), upTo('partial'));
    const dead = upTo('own-body');
    assert.equal(dead.lost, true);
    assert.deepEqual(lost(dead), ['core', 'primary1']);
    assert.equal(upTo('respawn-partial').lost, true);
    const back = upTo('respawn-full');
    assert.equal(back.lost, false);
    assert.deepEqual(worn(back), { ...Object.fromEntries(KIT_SLOTS.map((s) => [s, null])), undersuit: 'test_suit_spawn_01' });
  });

  test(`${version}: another character, the menu or a new session: not known`, () => {
    for (const name of ['new-character', 'to-menu', 'new-session']) assert.deepEqual(upTo(name).slots, {}, name);
    assert.equal(upTo('rejoin').slots.undersuit?.cls, 'test_suit_spawn_01');
    assert.equal(upTo('again').slots.undersuit, null);
  });

  test(`${version}: the compact form has classes and no ids`, () => {
    const full = upTo('full');
    const compact = kitCompact(full);
    assert.equal(compact.slots.core, 'test_heavy_core_01');
    assert.equal(compact.slots.hand, null);
    assert.ok(!KIT_SLOTS.some((s) => full.slots[s] && JSON.stringify(compact).includes(full.slots[s]!.id)));
  });

  test(`${version}: reset() forgets everything, for a change of channel`, () => {
    const reader = new KitReader();
    const all = sections(text);
    all.slice(0, 3).forEach((s) => s.lines.forEach((l) => reader.line(l)));
    reader.reset();
    assert.deepEqual(reader.kit.slots, {});
    // The new channel's log is read from its start: until a game mode loads, a list says nothing.
    all[2].lines.forEach((l) => reader.line(l));
    assert.deepEqual(reader.kit.slots, {});
  });
}
