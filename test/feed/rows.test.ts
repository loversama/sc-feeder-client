/** What the rows say: names, places, runs of small events, spending. Pure logic plus the real item table. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedItems, feedRow } from '../../shared/feed-view';
import { placeLabel, shopLabel } from '../../shared/place-label';
import { summarizeSpending } from '../../shared/spending';
import { tidyItemCode } from '../../shared/item-names';
import { nameOfItem, withItemName } from '../../electron/modules/item-names';
import { SOUND_SETTINGS, soundKeyFor, withAllSounds } from '../../shared/feed-events';

const ev = (eventType: string, x: any = {}) => ({ id: Math.random().toString(36), timestamp: '2026-12-19T10:00:00.000Z', killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: true, eventType, ...x }) as any;
const zone = (zoneType: string, action: string, ms: number, x: any = {}) => ev('location_change', { timestamp: new Date(1e12 + ms).toISOString(), eventData: { zoneType, action }, ...x });

test('items from the session have the names the game uses', () => {
  assert.equal(nameOfItem('klwe_rifle_energy_01_mag'), 'Gallant Rifle Battery (45 cap)');
  assert.equal(nameOfItem('behr_lmg_ballistic_01_mag'), 'FS-9 Magazine (75 cap)');
  assert.equal(nameOfItem('behr_sniper_ballistic_01_mag'), 'P6-LR Magazine (8 cap)');
  assert.match(nameOfItem('volt_sniper_energy_01_mag'), /^Zenith/);
  assert.equal(nameOfItem('crlf_consumable_healing_01'), 'MedPen (Hemozal)');
  assert.equal(nameOfItem('crlf_medgun_vial_01'), 'ParaMed Refill');
  assert.equal(nameOfItem('BEHR_BallisticGatling_S5'), 'AD5B Ballistic Gatling');
});

test('an item nobody knows yet is tidied, never blank and never a raw code', () => {
  assert.equal(tidyItemCode('klwe_rifle_energy_09_mag'), 'Klaus & Werner rifle energy magazine');
  for (const c of ['zzz_new_thing_01', 'BrandNewGun_S3', '']) {
    const n = nameOfItem(c);
    assert.ok(n && !n.includes('_'), n);
  }
});

test('a purchase row: item, quantity, shop, price, price each', () => {
  const e = withItemName(ev('shop_transaction', { eventData: { action: 'buy', item: 'klwe_rifle_energy_01_mag', quantity: 60, price: 14880, currency: 'UEC', shopName: 'SCShop_Centermass_NewBabbage' } }));
  assert.deepEqual(feedRow(e), { kind: 'purchase', title: 'Gallant Rifle Battery (45 cap) ×60', detail: 'Bought at Centermass, New Babbage · 248 each', amount: '14,880 UEC', tone: 'neutral' });
});

test('shops and places read as names', () => {
  assert.equal(shopLabel('SCShop_Hospital_Pharmacy_NewBab_01').text, 'Hospital Pharmacy, New Babbage');
  assert.equal(shopLabel('SCShop_NewBabbage_KelTo').text, 'Kel-To, New Babbage');
  assert.equal(shopLabel('SCShop_S_Levski_NyxNax').text, 'Nyx Nax, Levski');
  assert.equal(shopLabel('SCShop_CargoOfficePyroStation').text, 'Cargo Office, Pyro station');
  assert.equal(shopLabel(undefined).text, 'Shop');
  assert.equal(placeLabel('Stanton4_NewBabbage')?.text, 'New Babbage, microTech');
  assert.equal(placeLabel('RR_MIC_L1')?.text, 'MIC-L1 Shallow Frontier Station');
  assert.equal(placeLabel('OOC_Stanton4_L1')?.text, 'Near MIC-L1 Shallow Frontier Station');
  assert.equal(placeLabel('Stanton2a_TerraMillsHydro_HydroFarm')?.text, 'Near Cellin');
  for (const none of ['990905318651', 'AEGS_Idris_P', 'INVALID_LOCATION_ID', 'Unknown', '', undefined]) assert.equal(placeLabel(none), undefined, String(none));
});

test('a journey names where you came from; the first place does not invent one', () => {
  const at = (raw: string, from?: string) => feedRow(ev('location_change', { location: raw, eventData: { zoneType: 'inventory_location', action: 'enter', raw, from } }))!;
  assert.equal(at('RR_MIC_LEO', 'Stanton4_NewBabbage').title, 'Port Tressler, microTech');
  assert.equal(at('RR_MIC_LEO', 'Stanton4_NewBabbage').detail, 'Arrived from New Babbage, microTech');
  assert.equal(at('Stanton4_NewBabbage').detail, 'You are here');
});

test('a run of zone changes is one row; other rows and long gaps end it', () => {
  const min = 60_000;
  const buy = ev('shop_transaction', { timestamp: new Date(1e12 + 5 * min).toISOString(), eventData: { item: 'x', price: 1 } });
  const items = feedItems([zone('armistice', 'enter', 9 * min), zone('jurisdiction', 'enter', 8 * min, { destination: 'UEE Jurisdiction' }), zone('armistice', 'leave', 7 * min), buy, zone('armistice', 'enter', 4 * min), zone('armistice', 'leave', -30 * min)]);
  assert.deepEqual(items.map((i) => (i.type === 'group' ? `group of ${i.items.length}` : i.row!.title)), ['group of 3', 'x', 'Armistice zone', 'Armistice zone']);
  assert.equal((items[0] as any).title, 'Armistice zone entered');
  assert.equal((items[0] as any).detail, 'After Armistice zone → UEE jurisdiction');
});

test('kills and deaths keep their own card', () => {
  assert.equal(feedRow(ev('vehicle_destruction', { victims: ['TestPilot'], killers: ['Environment'] })), null);
  assert.equal(feedRow(ev(undefined as any, { victims: ['TestPilot'] })), null);
});

test("another player's shared event says whose it is", () => {
  const e = ev('mission_complete', { missionName: 'Cargo run', playerHandle: 'Org_Mate', metadata: { source: { server: true, local: false, external: true } } });
  assert.equal(feedRow(e, 'TestPilot')!.detail, 'Org_Mate · Contract complete');
  assert.equal(feedRow(e, 'org_mate')!.detail, 'Contract complete');
});

test('spending: periods, shops, other currencies stay apart', () => {
  const now = new Date(2026, 11, 19, 12);
  const p = (daysAgo: number, price: number, x: any = {}) => ({ id: String(Math.random()), timestamp: new Date(now.getTime() - daysAgo * 86_400_000).toISOString(), item: 'a', itemName: 'A', quantity: 1, price, currency: 'UEC', action: 'buy' as const, shopName: 'SCShop_Centermass_NewBabbage', ...x });
  const s = summarizeSpending([p(0, 100), p(0, 50, { itemName: 'B' }), p(3, 1000), p(20, 5000, { shopName: 'SCShop_KelTo_Orison' }), p(400, 7), p(1, 9, { currency: 'MER' })], now);
  assert.deepEqual([s.today, s.week, s.month, s.all, s.count], [150, 1150, 6150, 6157, 5]);
  assert.equal(s.days.length, 14);
  assert.deepEqual(s.days.at(-1), { date: '2026-12-19', total: 150, count: 2 });
  assert.equal(s.days.reduce((n, d) => n + d.total, 0), 1150);
  assert.equal(s.shops[0].name, 'Kel-To, Orison');
  assert.deepEqual(s.other, [{ currency: 'MER', total: 9 }]);
});

test('sounds: purchases, places, zones, travel and objectives are silent by default, and can be changed', () => {
  const prefs = withAllSounds({ enabled: true, eventSounds: { playerDeath: { type: 'none', path: 'x', volume: 1 } } as any });
  for (const t of ['shop_transaction', 'location_change', 'quantum_travel', 'objective_update', 'loadout', 'hangar', 'medical', 'incapacitated', 'activity', 'voip_channel']) {
    assert.equal(prefs.eventSounds[soundKeyFor(ev(t), { username: 'TestPilot', hasNpc: false })!].type, 'none', t);
  }
  assert.equal(prefs.eventSounds.playerDeath.type, 'none', "the player's own choice stays");
  assert.equal(SOUND_SETTINGS.playerDeath.default.type, 'default');
  assert.equal(withAllSounds({ enabled: true, eventSounds: { purchase: { type: 'default', path: 'clean_pop', volume: 1 } } as any }).eventSounds.purchase.path, 'clean_pop');
});
