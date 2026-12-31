import { test } from 'node:test';
import assert from 'node:assert/strict';
import { armourWeight } from '../../shared/telemetry/armour-weight';
import table from '../../shared/data/armour-weights.json';
import names from '../../shared/data/item-names.json';
import { periodView, summarizeSpending, type Purchase } from '../../shared/spending';

test('the weight class of armour, from the table built out of the item records', () => {
  for (const [cls, weight] of [
    ['cds_combat_medium_helmet_01_02_01', 'M'], ['cds_combat_medium_core_01_02_01', 'M'], ['cds_combat_heavy_backpack_01_01_01', 'H'],
    ['cds_combat_light_backpack_01_01_01', 'L'], ['ccc_medium_armor_arms_01_01_shrike', 'M'], ['doom_combat_medium_backpack_01_01_01', 'M'],
    ['CDS_Combat_Medium_Core_01_02_01', 'M'],
    // no weight word in the class name: the record says it
    ['thp_helmet_01_01_01', 'M'], ['qrt_combat_medium_backpack_01_01_01', 'M'],
    // the record counts where its own item text says otherwise
    ['slaver_combat_medium_arms_02_02_01', 'M'],
  ] as const) assert.equal(armourWeight(cls), weight, cls);
});

test('no weight for what the game gives none, and nothing is guessed from a name', () => {
  for (const cls of ['cds_undersuit_01_02_02', 'vgl_flightsuit_01_03_01', '987_jacket_01_01_01', '987_hat_01_01_dmc', 'cds_combat_superheavy_backpack_01_01_01',
    'behr_rifle_ballistic_01', 'made_up_heavy_core_01', 'cds_combat_medium', 'vanduul_pilot_core_01_01_01', '', undefined, null]) assert.equal(armourWeight(cls), undefined, String(cls));
});

test('the table is small and every entry in it is one the name table or a rule of it knows', () => {
  const entries = [...Object.values(table.prefixes), ...Object.values(table.classes)].flatMap((list) => list.split(' ').filter(Boolean));
  assert.equal(new Set(entries).size, entries.length, 'no entry twice');
  assert.ok(entries.length < 500, `${entries.length} entries`);
  const known = Object.keys(names);
  assert.ok(known.filter((c) => armourWeight(c)).length > 2000);
  // no undersuit or clothing is caught by a prefix (some jackets and pants ARE armour core and legs in
  // the game's records, so this goes by the names players see)
  const soft = /\b(Undersuit|Flight Suit|Shirt|Hat|Shoes|Gloves)\b/;
  assert.deepEqual(Object.entries(names).filter(([c, n]) => soft.test(n) && armourWeight(c)).map(([c, n]) => `${c} ${n}`), []);
});

test('spending: a bought armour piece carries its class for the tag, other things do not', () => {
  const at = new Date().toISOString();
  const buy = (id: string, item: string, itemName: string): Purchase => ({ id, timestamp: at, item, itemName, quantity: 1, price: 100, currency: 'aUEC', action: 'buy' });
  const ledger = summarizeSpending([buy('a', 'cds_combat_heavy_backpack_01_01_01', 'CSP-68H Backpack'), buy('b', 'behr_rifle_ballistic_01', 'P4-AR Rifle')]).ledger;
  assert.deepEqual(Object.fromEntries(ledger.map((e) => [e.id, e.cls])), { a: 'cds_combat_heavy_backpack_01_01_01', b: undefined });
  assert.deepEqual(periodView(ledger, 'all').items.map((g) => [g.name, g.cls]).sort(), [['CSP-68H Backpack', 'cds_combat_heavy_backpack_01_01_01'], ['P4-AR Rifle', undefined]]);
});
