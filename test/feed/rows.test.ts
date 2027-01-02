/** What the rows say: names, places, runs of small events, spending. Pure logic plus the real item table. */
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { feedItems, feedRow } from '../../shared/feed-view';
import { placeLabel, shopLabel } from '../../shared/place-label';
import { ledgerCsv, periodView, summarizeSpending } from '../../shared/spending';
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
  assert.deepEqual(feedRow(e), { kind: 'purchase', title: 'Bought 60 × Gallant Rifle Battery (45 cap)', detail: 'CenterMass, New Babbage · 248 each', amount: '14,880 aUEC', tone: 'neutral', places: [{ text: 'New Babbage', id: 'new-babbage' }], names: [{ text: 'Gallant Rifle Battery (45 cap)', kind: 'item', id: 'klwe_rifle_energy_01_mag' }] });
});

test('shops and places read as names', () => {
  assert.equal(shopLabel('SCShop_Hospital_Pharmacy_NewBab_01').text, 'Hospital pharmacy, New Babbage');
  assert.equal(shopLabel('SCShop_NewBabbage_KelTo').text, 'Kel-To, New Babbage');
  assert.equal(shopLabel('SCShop_S_Levski_NyxNax').text, 'Nyx Nax, Levski');
  assert.equal(shopLabel('SCShop_CargoOfficePyroStation').text, 'Cargo office, stations in Pyro');
  assert.equal(shopLabel(undefined).text, 'Shop');
  assert.equal(placeLabel('Stanton4_NewBabbage')?.text, 'New Babbage, microTech');
  assert.equal(placeLabel('RR_MIC_L1')?.text, 'MIC-L1 Shallow Frontier Station');
  assert.equal(placeLabel('OOC_Stanton4_L1')?.text, 'Near MIC-L1 Shallow Frontier Station');
  assert.equal(placeLabel('Stanton2a_TerraMillsHydro_HydroFarm')?.text, 'Terra Mills HydroFarm, Cellin');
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
  assert.deepEqual(items.map((i) => (i.type === 'group' ? [i.title, i.amount, i.items.length] : i.row!.title)), [['2 purchases at CenterMass, New Babbage', '150 aUEC', 2], 'Bought 2 × x', 'Rented 2 × x']);
});

test("somebody else's folded rows still say whose they are", () => {
  const theirs = (type: string, ms: number, eventData: any) => ev(type, { timestamp: new Date(1e12 + ms).toISOString(), playerHandle: 'Org_Mate', metadata: { sharedVia: 'TESTORG' }, eventData, ...(type === 'location_change' ? { destination: 'Armistice Zone' } : {}) });
  const one = (events: any[]) => { const [g] = feedItems(events, 'TestPilot'); return g.type === 'group' ? [g.title, g.detail] : []; };
  const buy = { action: 'buy', item: 'x', price: 5, shopName: 'SCShop_Centermass_NewBabbage' };
  assert.deepEqual(one([theirs('shop_transaction', 2, buy), theirs('shop_transaction', 1, buy)]), ['2 purchases at CenterMass, New Babbage', 'Org_Mate (TESTORG)']);
  const zone = (action: string) => ({ zoneType: 'armistice', action });
  assert.deepEqual(one([theirs('location_change', 2, zone('leave')), theirs('location_change', 1, zone('enter'))]), ['Armistice zone', 'Org_Mate (TESTORG) · In and out ×2 · now outside']);
});

test("walking along one zone's edge is one line: in and out, and where you are now", () => {
  const min = 60_000;
  // newest first, as the feed has them: 12 changes in 12 minutes at one station
  const flap = Array.from({ length: 12 }, (_, i) => zone('armistice', i % 2 ? 'leave' : 'enter', (12 - i) * min));
  const [g, ...rest] = feedItems(flap);
  assert.equal(rest.length, 0);
  assert.ok(g.type === 'group');
  assert.deepEqual([g.title, g.detail, g.items.length], ['Armistice zone', 'In and out ×12 · now inside', 12]);
  const out = feedItems([zone('armistice', 'leave', 2 * min), zone('armistice', 'enter', min)])[0] as any;
  assert.equal(out.detail, 'In and out ×2 · now outside');
});

test('the same objective several times at once reads "×4"; different objectives keep their count', () => {
  const obj = (text: string, i: number) => ev('objective_update', { id: `o${i}`, timestamp: new Date(1e12 - i).toISOString(), objectiveText: text, eventData: { objectiveId: `sample_obj_${i}`, missionId: 'sample_mission' } });
  const same = feedItems([0, 1, 2, 3].map((i) => obj('Collect Shipment from Sample Depot', i)))[0] as any;
  assert.deepEqual([same.title, same.detail, same.items.length], ['Collect Shipment from Sample Depot', 'New objective ×4', 4]);
  const mixed = feedItems([obj('Deliver Shipment to Sample Port', 0), obj('Collect Shipment from Sample Depot', 1)])[0] as any;
  assert.deepEqual([mixed.title, mixed.detail], ['Deliver Shipment to Sample Port', 'New objective · 2 objective updates']);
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
  assert.deepEqual(s.days.at(-1), { date: '2026-12-19', total: 150, count: 2, income: 0, incomeCount: 0 });
  assert.equal(s.net, null, 'no wallet data: net unknown, not zero');
  assert.equal(s.incomeSince, null);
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

test('income: wallet increases are exact income; the reason is a guess (contract just before) or unknown', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const s = summarizeSpending(
    [{ id: 'p1', timestamp: at(30), item: 'a', itemName: 'Med Pen', quantity: 1, price: 2000, currency: 'UEC', action: 'buy', shopName: 'SCShop_Centermass_NewBabbage' }],
    now,
    {
      wallet: { since: at(60 * 24 * 3), changes: [{ t: at(30), delta: -2000 }, { t: at(20), delta: 15000 }, { t: at(10), delta: 4000 }] },
      contracts: [{ timestamp: at(20 + 1.5 / 60), name: 'Test Delivery' }], // reward lands ~1.5 s after the contract ends
    },
  );
  assert.deepEqual([s.income.today, s.income.count], [19000, 2]);
  assert.equal(s.today, 2000, 'the -2000 wallet change is the purchase, not counted twice');
  assert.equal(s.net!.today, 17000);
  assert.deepEqual(s.topEarnings.map((e) => [e.label, e.amount, !!e.likely]), [['Contract reward: Test Delivery', 15000, true], ['Other money in, reason not in the game data', 4000, false]]);
  assert.deepEqual(s.topPurchases.map((e) => [e.label, e.amount]), [['Bought Med Pen', 2000]]);
  assert.deepEqual(s.days.at(-1), { date: '2026-12-19', total: 2000, count: 1, income: 19000, incomeCount: 2 });
});

test('income: a cargo sale is counted once, when the wallet confirms it; otherwise it is an estimate outside the totals', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const sales = [{ id: 's1', timestamp: at(50), amount: 48200, shopName: 'SCShop_Cargo_Office' }, { id: 's2', timestamp: at(40), amount: 9000 }];
  const cargoBuy = { id: 'b1', timestamp: at(55), item: 'cargo', itemName: 'Cargo', quantity: 16, price: 31500, currency: 'UEC', action: 'buy' as const, commodity: true };
  const wallet = { since: at(600), changes: [{ t: at(54.5), delta: -31500 }, { t: at(49.5), delta: 48200 }] };
  const s = summarizeSpending([cargoBuy], now, { sales, wallet });
  assert.deepEqual([s.income.today, s.income.count], [48200, 1], 'the confirmed sale; its wallet change is not a second income');
  assert.equal(s.topEarnings[0].label.startsWith('Sold cargo'), true);
  assert.deepEqual(s.confirmedIds.sort(), ['b1', 's1']);
  assert.deepEqual([s.today, s.count], [31500, 1], 'the cargo buy is confirmed by the -31500 change');
  assert.deepEqual([s.incomeEstimate.today, s.incomeEstimate.count], [9000, 1], 's2: no matching wallet change');
  assert.equal(s.spendEstimate.count, 0);
  assert.equal(s.net!.today, 48200 - 31500);
  // telemetry off: nothing confirms the trades, both are estimates and net is unknown
  const off = summarizeSpending([cargoBuy], now, { sales });
  assert.deepEqual([off.income.all, off.today, off.incomeEstimate.all, off.spendEstimate.all, off.net], [0, 0, 57200, 31500, null]);
});

test('money: aUEC sent is spending; net only counts from when the wallet was first read', () => {
  const now = new Date(2026, 11, 19, 12);
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000).toISOString();
  const p = (d: number, price: number) => ({ id: `p${d}`, timestamp: daysAgo(d), item: 'a', itemName: 'A', quantity: 1, price, currency: 'UEC', action: 'buy' as const });
  const s = summarizeSpending([p(10, 5000), p(1, 1000)], now, {
    transfers: [{ id: 't1', timestamp: daysAgo(0.1), amount: 25000 }],
    wallet: { since: daysAgo(2), changes: [{ t: daysAgo(1.5), delta: 40000 }] },
  });
  assert.deepEqual([s.week, s.month, s.all], [26000, 31000, 31000]);
  assert.equal(s.net!.month, 40000 - 26000, 'the purchase 10 days ago is before income was known: left out of net');
  assert.equal(s.net!.all, 14000);
  assert.ok(s.topPurchases.some((e) => e.label === 'Sent to a player' && e.amount === 25000));
});

test('wallet history: kept on disk, starts when telemetry first streams, ignores zero changes', async () => {
  const { WalletHistory } = await import('../../electron/modules/wallet-history');
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-wallet-'));
  const file = path.join(dir, 'wallet-history.json');
  const h = new WalletHistory(file, () => new Date('2026-12-19T10:00:00Z'));
  assert.deepEqual(h.get(), { since: null, changes: [] });
  assert.equal(fs.existsSync(file), false, 'nothing written before telemetry streamed');
  h.markReading();
  h.markReading('2026-12-19T11:00:00Z');
  h.add(0);
  h.add(1500, '2026-12-19T10:05:00Z');
  const again = new WalletHistory(file);
  assert.deepEqual(again.get(), { since: '2026-12-19T10:00:00.000Z', changes: [{ t: '2026-12-19T10:05:00Z', delta: 1500 }] });
  fs.rmSync(dir, { recursive: true, force: true });
});

test('money out the log does not explain: wallet decreases beyond logged spending, per day, from when the wallet was read', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const buy = { id: 'p1', timestamp: at(30), item: 'a', itemName: 'Med Pen', quantity: 1, price: 2000, currency: 'UEC', action: 'buy' as const };
  // the purchase has its own -2000 change; a -700 with no log line (a repair, a fine...) lowers net by 700
  const s = summarizeSpending([buy], now, { wallet: { since: at(600), changes: [{ t: at(29.9), delta: -2000 }, { t: at(10), delta: -700 }, { t: at(5), delta: 5000 }] } });
  assert.deepEqual([s.today, s.count], [2700, 2], 'the purchase counts once, plus 700 other');
  assert.equal(s.net!.today, 5000 - 2700);
  assert.ok(s.topPurchases.some((e) => e.label.startsWith('Other money out') && e.amount === 700));
  // two purchases between frames arrive as one change: nothing extra
  const two = summarizeSpending([buy, { ...buy, id: 'p2', price: 500 }], now, { wallet: { since: at(600), changes: [{ t: at(29.9), delta: -2500 }] } });
  assert.deepEqual([two.today, two.count], [2500, 2]);
});

test('a contract reward is attributed once: a second increase after the same contract has no reason', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const s = summarizeSpending([], now, { contracts: [{ timestamp: at(10), name: 'Test Delivery' }], wallet: { since: at(60), changes: [{ t: at(10 - 2 / 60), delta: 15000 }, { t: at(10 - 5 / 60), delta: 3000 }, { t: at(8), delta: 700 }] } });
  // the two increases without a reason on the same day are one 'Other money in' line (3000 + 700, 2 changes)
  assert.deepEqual(s.topEarnings.map((e) => [e.amount, !!e.likely]), [[15000, true], [3700, false]]);
  assert.equal(s.ledger.find((e) => e.kind === 'other-in')?.changes, 2);
  // too long after the contract: not its reward
  const late = summarizeSpending([], now, { contracts: [{ timestamp: at(10), name: 'Test Delivery' }], wallet: { since: at(60), changes: [{ t: at(9), delta: 15000 }] } });
  assert.equal(late.topEarnings[0].likely, undefined);
});

test('insurance claims cost money only when the wallet dropped right after one', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const claims = [{ timestamp: at(40) }, { timestamp: at(30) }, { timestamp: at(20) }];
  const s = summarizeSpending([], now, { claims, wallet: { since: at(600), changes: [{ t: at(30), delta: -18000 }] } });
  assert.deepEqual([s.today, s.count], [18000, 1], 'one claim of three moved money');
  assert.deepEqual(s.topPurchases.map((e) => [e.label, e.amount, !!e.likely]), [['Insurance claim', 18000, true]]);
  assert.equal(summarizeSpending([], now, { claims }).count, 0, 'no wallet data: a claim is not spending');
});

test('quantum calibration and a cancelled route read plainly', async () => {
  const { feedRow } = await import('../../shared/feed-view');
  const base = { id: 'q', timestamp: '2026-11-30T15:10:00.000Z', killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: true, eventType: 'quantum_travel' } as any;
  assert.deepEqual([feedRow({ ...base, eventData: { phase: 'calibration', by: 'Crew_Mate', done: true } })!.title, feedRow({ ...base, eventData: { phase: 'calibration', by: 'Crew_Mate', done: true } })!.detail], ['Quantum calibration', 'Crew_Mate calibrated the jump']);
  assert.equal(feedRow({ ...base, eventData: { phase: 'cancelled' } })!.title, 'Quantum route cancelled');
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

test('spending ledger: every line in and out, newest first; the totals are made of it', () => {
  const now = new Date(2026, 11, 19, 12);
  const at = (minAgo: number) => new Date(now.getTime() - minAgo * 60_000).toISOString();
  const buy = { id: 'b1', timestamp: at(30), item: 'a', itemName: 'Test Armor', quantity: 1, price: 2000, currency: 'UEC', action: 'buy' as const, shopName: 'SCShop_Centermass_NewBabbage' };
  const s = summarizeSpending([buy], now, {
    transfers: [{ id: 't1', timestamp: at(20), amount: 500 }],
    contracts: [{ timestamp: at(10), name: 'Test Delivery' }],
    sales: [{ id: 's1', timestamp: at(50), amount: 900 }],
    wallet: { since: at(600), changes: [{ t: at(30 - 1 / 60), delta: -2000 }, { t: at(10 - 2 / 60), delta: 15000 }, { t: at(5), delta: 300 }] },
  });
  assert.deepEqual(s.ledger.map((e) => [e.dir, e.kind, e.amount, !!e.estimate]), [
    ['in', 'other-in', 300, false],
    ['in', 'contract', 15000, false],
    ['out', 'transfer', 500, false],
    ['out', 'shop', 2000, false],
    ['in', 'cargo-sale', 900, true],
  ]);
  const counted = (dir: 'in' | 'out') => s.ledger.filter((e) => e.dir === dir && !e.estimate).reduce((n, e) => n + e.amount, 0);
  assert.equal(counted('in'), s.income.all);
  assert.equal(counted('out'), s.all);
  assert.equal(s.ledger.find((e) => e.kind === 'shop')?.shop, 'CenterMass, New Babbage');
});

test('spending period view: lists, income sources and shop groups for the chosen period only', () => {
  const now = new Date(2026, 11, 19, 12);
  const day = (d: number, h = 0) => new Date(now.getTime() - d * 86_400_000 - h * 3_600_000).toISOString();
  const ledger: any[] = [
    { id: 'a', timestamp: day(0, 1), label: 'Contract reward', amount: 10000, dir: 'in', kind: 'contract', likely: true },
    { id: 'b', timestamp: day(0, 2), label: 'Other money in', amount: 700, dir: 'in', kind: 'other-in', changes: 3 },
    { id: 'c', timestamp: day(3), label: 'Sold cargo', amount: 4000, dir: 'in', kind: 'cargo-sale' },
    { id: 'd', timestamp: day(3), label: 'Sold cargo', amount: 999, dir: 'in', kind: 'cargo-sale', estimate: true },
    { id: 'e', timestamp: day(0, 3), label: 'Bought A', amount: 300, dir: 'out', kind: 'shop', shop: 'Shop One', item: 'A' },
    { id: 'f', timestamp: day(20), label: 'Bought B', amount: 5000, dir: 'out', kind: 'shop', shop: 'Shop Two', item: 'B' },
    { id: 'g', timestamp: day(1), label: 'Sent to a player', amount: 200, dir: 'out', kind: 'transfer' },
  ];
  const today = periodView(ledger, 'today', now);
  assert.deepEqual(today.entries.map((e) => e.id), ['a', 'b', 'e']);
  assert.deepEqual(today.sources, [{ name: 'Contract rewards', total: 10000, count: 1 }, { name: 'Not in the game data', total: 700, count: 3 }]);
  assert.deepEqual(today.shops, [{ name: 'Shop One', total: 300, count: 1 }]);
  const week = periodView(ledger, 'week', now);
  assert.deepEqual(week.sources.map((g) => [g.name, g.total]), [['Contract rewards', 10000], ['Cargo sold', 4000], ['Not in the game data', 700]], 'estimates are listed, never counted');
  assert.ok(week.entries.some((e) => e.id === 'd' && e.estimate));
  assert.deepEqual(week.topPurchases.map((e) => e.id), ['e', 'g']);
  const all = periodView(ledger, 'all', now);
  assert.deepEqual(all.items.map((g) => g.name), ['B', 'A']);
  assert.deepEqual(all.topEarnings.map((e) => e.id), ['a', 'c', 'b']);
});

test('spending CSV: oldest first, in / out columns, source, quoted labels', () => {
  const csv = ledgerCsv([
    { id: '2', timestamp: '2026-12-19T11:00:00.000Z', label: 'Bought 2 × Test, "Large"', amount: 1234.4, dir: 'out', kind: 'shop' },
    { id: '1', timestamp: '2026-12-19T10:00:00.000Z', label: 'Contract reward: Test Delivery', amount: 15000, dir: 'in', kind: 'contract', likely: true },
    { id: '3', timestamp: '2026-12-19T12:00:00.000Z', label: 'Sold cargo', amount: 900, dir: 'in', kind: 'cargo-sale', estimate: true },
  ]);
  assert.equal(csv, [
    'date,what,in_uec,out_uec,source',
    '2026-12-19T10:00:00.000Z,Contract reward: Test Delivery,15000,,wallet',
    '2026-12-19T11:00:00.000Z,"Bought 2 × Test, ""Large""",,1234,log',
    '2026-12-19T12:00:00.000Z,Sold cargo,900,,estimate',
    '',
  ].join('\r\n'));
});

test('sounds: every default has a file, and a stored sound that was removed falls back to the default', () => {
  for (const [key, s] of Object.entries(SOUND_SETTINGS)) assert.ok(fs.existsSync(path.join('public/sounds', `${s.default.path}.mp3`)), `${key}: ${s.default.path}`);
  const out = withAllSounds({ enabled: true, eventSounds: {
    crash: { type: 'default', path: 'kill-event-high', volume: 0.3 },
    playerDeath: { type: 'none', path: 'kill-event', volume: 0.8 },
    playerKill: { type: 'custom', path: 'C:\\sounds\\mine.wav', volume: 0.5 },
  } } as any).eventSounds;
  assert.deepEqual(out.crash, { type: 'default', path: SOUND_SETTINGS.crash.default.path, volume: 0.3 });
  assert.deepEqual(out.playerDeath, { type: 'none', path: SOUND_SETTINGS.playerDeath.default.path, volume: 0.8 });
  assert.equal(out.playerKill.path, 'C:\\sounds\\mine.wav');
});
