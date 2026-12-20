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
  assert.deepEqual(feedRow(e), { kind: 'purchase', title: 'Bought 60 × Gallant Rifle Battery (45 cap)', detail: 'Centermass, New Babbage · 248 each', amount: '14,880 aUEC', tone: 'neutral', places: [{ text: 'New Babbage', id: 'new-babbage' }] });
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
  const trip = at('RR_MIC_LEO', 'Stanton4_NewBabbage');
  assert.deepEqual([trip.title, trip.detail], ['Arrived at Port Tressler, microTech', 'From New Babbage, microTech']);
  assert.deepEqual(trip.places!.map((p) => p.id), ['port-tressler', 'new-babbage']);
  assert.deepEqual([at('Stanton4_NewBabbage').title, at('Stanton4_NewBabbage').detail], ['At New Babbage, microTech', '']);
});

test('a run of zone changes is one row; other rows and long gaps end it', () => {
  const min = 60_000;
  const buy = ev('shop_transaction', { timestamp: new Date(1e12 + 5 * min).toISOString(), eventData: { item: 'x', price: 1 } });
  const items = feedItems([zone('armistice', 'enter', 9 * min), zone('jurisdiction', 'enter', 8 * min, { destination: 'UEE Jurisdiction' }), zone('armistice', 'leave', 7 * min), buy, zone('armistice', 'enter', 4 * min), zone('armistice', 'leave', -30 * min)]);
  assert.deepEqual(items.map((i) => (i.type === 'group' ? `group of ${i.items.length}` : i.row!.title)), ['group of 3', 'Bought x', 'Armistice zone', 'Armistice zone']);
  assert.equal((items[0] as any).title, 'Armistice zone entered');
  assert.equal((items[0] as any).detail, 'After Armistice zone → UEE jurisdiction');
});

test('purchases at one shop fold into a total; another shop or a rental does not join', () => {
  const at = (shopName: string, price: number, ms: number, action = 'buy') => ev('shop_transaction', { timestamp: new Date(1e12 + ms).toISOString(), eventData: { action, item: 'x', price, quantity: 2, currency: 'UEC', shopName } });
  const items = feedItems([at('SCShop_Centermass_NewBabbage', 100, 3000), at('SCShop_Centermass_NewBabbage', 50, 2000), at('SCShop_KelTo_Orison', 7, 1000), at('SCShop_KelTo_Orison', 9, 500, 'rent')]);
  assert.deepEqual(items.map((i) => (i.type === 'group' ? [i.title, i.amount, i.items.length] : i.row!.title)), [['2 purchases at Centermass, New Babbage', '150 aUEC', 2], 'Bought 2 × x', 'Rented 2 × x']);
});

test("somebody else's folded rows still say whose they are", () => {
  const theirs = (type: string, ms: number, eventData: any) => ev(type, { timestamp: new Date(1e12 + ms).toISOString(), playerHandle: 'Org_Mate', metadata: { sharedVia: 'TESTORG' }, eventData, ...(type === 'location_change' ? { destination: 'Armistice Zone' } : {}) });
  const one = (events: any[]) => { const [g] = feedItems(events, 'TestPilot'); return g.type === 'group' ? [g.title, g.detail] : []; };
  const buy = { action: 'buy', item: 'x', price: 5, shopName: 'SCShop_Centermass_NewBabbage' };
  assert.deepEqual(one([theirs('shop_transaction', 2, buy), theirs('shop_transaction', 1, buy)]), ['2 purchases at Centermass, New Babbage', 'Org_Mate (TESTORG)']);
  const zone = (action: string) => ({ zoneType: 'armistice', action });
  assert.deepEqual(one([theirs('location_change', 2, zone('leave')), theirs('location_change', 1, zone('enter'))]), ['Armistice zone left', 'Org_Mate (TESTORG) · After Armistice zone']);
});

test('only places we know are links; a jurisdiction links to its planet', () => {
  const j = (destination: string) => feedRow(ev('location_change', { destination, eventData: { zoneType: 'jurisdiction', action: 'enter' } }))!;
  assert.deepEqual(j('microTech Jurisdiction').places, [{ text: 'microTech', id: 'microtech' }]);
  assert.deepEqual(j('Hurston Dynamics Jurisdiction').places, [{ text: 'Hurston', id: 'hurston' }]);
  assert.equal(j('UEE Jurisdiction').places, undefined);
  const qt = feedRow(ev('quantum_travel', { eventData: { phase: 'arrived', from: 'Nyx_Kaboos', to: '990905318651' } }))!;
  assert.equal(qt.places, undefined);
});

test("somebody else's death without details is one quiet row", () => {
  const e = ev('death', { victims: ['Somebody_Else'], killers: ['Unknown'], isPlayerInvolved: false, location: 'Stanton4 NewBabbage' });
  assert.deepEqual(feedRow(e, 'TestPilot'), { kind: 'death', title: 'Somebody_Else died near New Babbage', detail: '', tone: 'neutral', places: [{ text: 'New Babbage', id: 'new-babbage' }] });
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

test('boarding ships one after another: their crew channels fold into one row that lists the ships', () => {
  const min = 60_000;
  const ch = (ship: string, action: 'joined' | 'left', at: number) =>
    ev('voip_channel', { timestamp: new Date(1e12 + at).toISOString(), channelName: `${ship} : TestPilot`, eventData: { action, self: true, shipName: ship } });
  const items = feedItems([ch('Argo MPUV', 'left', 6 * min), ch('Argo MPUV', 'joined', 5 * min), ch('Esperia Talon', 'left', 4 * min), ch('Esperia Talon', 'joined', 3 * min), ch('Anvil Pisces', 'left', 2 * min)]);
  assert.equal(items.length, 1);
  const g = items[0] as any;
  assert.equal(g.type, 'group');
  assert.equal(g.title, 'Argo MPUV channel');
  assert.equal(g.detail, 'You left · 5 channel changes · Anvil Pisces → Esperia Talon → Argo MPUV');
  assert.equal(feedItems([ch('Argo MPUV', 'joined', 0)])[0].type, 'event', 'a single channel change stays a row');
});
