/**
 * The feed path end to end: Game.log lines → parser → processor → store → SQLite, plus the server's copies of
 * the same moments through the socket handler. Run with:  npm run test:feed
 * fixtures/session-5.0.205.txt: real 5.0.205 lines, names and ids replaced. server-copies.json: what the
 * server sends back for them.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { parseLogContent, resetParserState } from '../../electron/modules/log-parser';
import { initializeEventProcessor, getGlobalKillEvents, getCurrentEventStore, loadMoreEvents } from '../../electron/modules/event-processor';
import '../../electron/modules/server-connection';
import { mergeSameMoment, serverEventToClient } from '../../shared/feed-events';
import { seen } from './stubs/app-modules';
import { feedRow } from '../../shared/feed-view';
import { placeLabel } from '../../shared/place-label';
import { getSpending } from '../../electron/modules/spending';
import { SOUND_SETTINGS, deathLabel, isCombatEvent, plainPlace, quietDeathLine, isSameMoment, serverEventToClient, soundKeyFor } from '../../shared/feed-events';

const fx = (n: string) => fs.readFileSync(path.join(process.env.FEED_FIXTURES!, n), 'utf8');
const LOG = fx('session-5.0.205.txt');
const COPIES: any[] = JSON.parse(fx('server-copies.json'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-feed-'));
process.env.FEED_TEST_DIR = dir;

const fromServer = async (e: any) => { seen.serverHandlers.get('processed_event')!(structuredClone(e)); await new Promise((r) => setTimeout(r, 12)); };
const rows = async () => (await getGlobalKillEvents(500)) as any[];
const saved = () => {
  const db = new Database(path.join(dir, 'data', 'events.db'), { readonly: true });
  const list = db.prepare('SELECT id, source, event_data FROM events').all() as any[];
  db.close();
  return list.map((r) => ({ id: r.id, source: r.source, ...JSON.parse(r.event_data) }));
};

before(async () => {
  await initializeEventProcessor();
  await parseLogContent(LOG, false);
  for (const c of COPIES) await fromServer(c);
  // one more line, so the last loadout burst is closed
  await parseLogContent('<2026-12-19T10:14:30.000Z> [Notice] <Idle> nothing\n', false);
});

test('each moment is one row, whoever reported it', async () => {
  const list = await rows();
  const describe = list.map((e) => `${e.timestamp} ${e.eventType ?? e.deathType} ${e.eventDescription}`).sort();
  const count = (t: string) => list.filter((e) => e.eventType === t).length;
  assert.equal(count('shop_transaction'), 9, describe.join('\n'));
  assert.equal(count('location_change'), 9, describe.join('\n')); // 5 armistice, 2 jurisdiction, monitored space, New Babbage inventory
  assert.equal(count('mission_accepted'), 1);
  assert.equal(count('objective_update'), 1);
  assert.equal(count('quantum_travel'), 1, describe.join('\n'));
  assert.equal(count('voip_channel'), 1);
  assert.equal(count('hangar'), 1);
  assert.equal(count('loadout'), 3);
  assert.equal(list.filter(isCombatEvent).length, 1);
  assert.equal(list.length, 27, describe.join('\n'));
});

test('nothing that is not a death looks like one', async () => {
  for (const e of await rows()) {
    assert.ok(!/unknown/i.test(e.eventDescription), e.eventDescription);
    assert.ok(e.eventDescription.trim(), e.id);
    if (isCombatEvent(e)) continue;
    assert.ok(e.eventType, e.id);
    assert.deepEqual([e.killers, e.victims], [[], []], e.id);
  }
  assert.equal(deathLabel('Unknown'), 'Death');
  assert.equal(deathLabel('Collision'), 'Collision Death');
});

test('the collision death: one row, one CSV line, confirmed by the server', async () => {
  const [death, ...more] = (await rows()).filter(isCombatEvent);
  assert.equal(more.length, 0);
  assert.equal(death.deathType, 'Collision');
  assert.deepEqual(death.victims, ['TestPilot']);
  assert.deepEqual([death.metadata.source.local, death.metadata.source.server], [true, true]);
  assert.equal(placeLabel(death.location)?.text, 'Near MIC-L1 Shallow Frontier Station', 'where the ship broke up, not the last zone or the stale server location');
  assert.equal(seen.csv.length, 1);
  assert.equal(seen.notifications.filter((n) => /Collision/.test(n)).length, 0, 'hours old: no desktop notification (a live one: restart.test.ts)');
});

test('every row is in the local history, and no save is reported as failed', async () => {
  const stored = saved();
  assert.deepEqual(stored.map((r) => r.id).sort(), (await rows()).map((e) => e.id).sort());
  assert.deepEqual(seen.errors.filter((e) => /EventDatabase|EventStore/.test(e)), []);
  assert.equal(stored.filter((r) => r.source === 'both').length, COPIES.length);
});

test('sounds: only the contract and the death ring', async () => {
  const audible = (k: any) => k && SOUND_SETTINGS[k as keyof typeof SOUND_SETTINGS].default.type !== 'none';
  const keys = (await rows()).map((e) => [isCombatEvent(e) ? 'death' : e.eventType, soundKeyFor(e, { username: 'TestPilot', hasNpc: false })]).filter(([, k]) => audible(k));
  assert.deepEqual(keys.sort(), [['death', 'playerDeath'], ['mission_accepted', 'missionAccepted']]);
});

test('reading the same Game.log again after a restart adds nothing and announces nothing', async () => {
  const before = (await rows()).map((e) => e.id).sort();
  const sent = seen.renderer.length;
  const csv = seen.csv.length;
  resetParserState();
  await parseLogContent(LOG + '<2026-12-19T10:14:30.000Z> [Notice] <Idle> nothing\n', true);
  for (const c of COPIES) await fromServer(c);
  assert.deepEqual((await rows()).map((e) => e.id).sort(), before);
  assert.ok(seen.renderer.slice(sent).every((d) => d.isNew === false && d.announce === false));
  assert.equal(seen.csv.length, csv);
});

test('the server copy may come first', async () => {
  const at = new Date().toISOString();
  const copy = structuredClone(COPIES.find((c) => c.type === 'shop_transaction'));
  Object.assign(copy, { id: '5eed0000-0000-4000-8000-0000000000aa', timestamp: at, correlationId: 'shop_first' });
  await fromServer(copy);
  const line = LOG.split('\n').filter((l) => /ShopUIProvider/.test(l)).slice(0, 2).map((l) => l.replace(/^<[^>]+>/, `<${at}>`));
  await parseLogContent(line.join('\n') + '\n', false);
  const mine = (await rows()).filter((e) => e.timestamp === at);
  assert.equal(mine.length, 1);
  assert.equal(mine[0].id, copy.id, 'the row on screen is updated, not replaced by a second one');
  const sent = seen.renderer.filter((d) => d.event.timestamp === at);
  assert.deepEqual(sent.map((d) => d.announce), [true, false]);
});

test('an event an org mate shares is their row: named, silent, and not my spending', async () => {
  const before = getSpending().summary.all;
  const at = new Date(Date.now() - 1000).toISOString();
  seen.serverHandlers.get('shared_event')!({ via: { type: 'org', tag: 'TESTORG' }, event: { id: '5eed0000-0000-4000-8000-0000000000bb', type: 'shop_transaction', timestamp: at, visibility: 'private', data: { playerHandle: 'Org_Mate', action: 'buy', item: 'crlf_medgun_vial_01', itemDisplayName: 'ParaMed Refill', quantity: 2, price: 500, currency: 'UEC', shopName: 'SCShop_H_Pharmacy_Levski' } } });
  await new Promise((r) => setTimeout(r, 20));
  const row = (await rows()).find((e) => e.timestamp === at);
  assert.deepEqual([feedRow(row, 'TestPilot')!.title, feedRow(row, 'TestPilot')!.detail], ['Bought 2 × ParaMed Refill', 'Org_Mate (TESTORG) · Pharmacy, Levski · 250 each']);
  assert.equal(seen.renderer.at(-1).announce, false);
  assert.equal(row.isPlayerInvolved, false);
  assert.equal(getSpending().summary.all, before);
});

test('two different things in one second stay two rows; buying the same thing twice is two purchases', () => {
  const zone = (zoneType: string, ms: number) => ({ id: zoneType, timestamp: new Date(1e12 + ms).toISOString(), killers: [], victims: [], deathType: 'Unknown', eventType: 'location_change', eventDescription: zoneType, isPlayerInvolved: true, eventData: { zoneType, action: 'enter' } }) as any;
  assert.ok(!isSameMoment(zone('monitored_space', 0), zone('armistice', 715)));
  const buy = (id: string, ms: number) => ({ ...zone('x', ms), id, eventType: 'shop_transaction', eventData: { item: 'a', price: 5, quantity: 1 } }) as any;
  assert.ok(!isSameMoment(buy('1', 0), buy('2', 400)));
  assert.ok(isSameMoment(buy('1', 0), buy('2', 0)));
  const other = { ...buy('2', 0), playerHandle: 'SomeoneElse' };
  assert.ok(!isSameMoment({ ...buy('1', 0), playerHandle: 'TestPilot' }, other), 'another player buying the same thing is not me');
});

test('every server event type gets a typed row or none; an unknown type is never a death', () => {
  const types = ['vehicle_destruction', 'player_kill', 'environmental_death', 'player_login', 'player_logout', 'death', 'mission_complete', 'mission_accepted', 'mission_failed', 'mission_shared', 'mission_ended', 'party_event', 'location_change', 'quantum_travel', 'voip_event', 'respawn', 'shop_transaction', 'mission_objective', 'status_effect', 'reward_earned', 'emergency_services', 'telemetry_event', 'hangar_event', 'health_event', 'something_from_2027'];
  for (const type of types) {
    const e = serverEventToClient({ id: type, type, timestamp: '2026-12-19T10:00:00Z', data: {} }, 'TestPilot');
    if (!e) continue;
    assert.ok(!isCombatEvent(e), type);
    assert.ok(e.eventDescription && !/unknown defeated/i.test(e.eventDescription), type);
    const key = soundKeyFor({ ...e, isPlayerInvolved: true }, { username: 'TestPilot', hasNpc: false })!;
    if (!['mission_complete', 'mission_accepted', 'party_event'].includes(type)) assert.equal(SOUND_SETTINGS[key].default.type, 'none', type);
  }
  assert.equal(serverEventToClient({ id: 'n', type: 'quantum_travel', data: { phase: 'arrived', nearby: true, self: false } }, 'TestPilot'), null);
  const mate = serverEventToClient({ id: 'm', type: 'mission_complete', data: { playerHandle: 'Org_Mate', missionName: 'Cargo run' } }, 'TestPilot')!;
  assert.equal(mate.eventDescription, 'Org_Mate: Contract Complete: Cargo run');
});

test('spending adds up the session once, server copies included', () => {
  const { summary, recent } = getSpending(new Date('2026-12-19T12:00:00Z'));
  const session = recent.filter((e) => e.timestamp < '2026-12-19T10:14');
  assert.equal(session.length, 9);
  assert.equal(session.reduce((n, e) => n + (e.eventData!.price as number), 0), 83_730);
  assert.ok(summary.all >= 83_730);
  assert.equal(session[0].eventData!.itemName, 'Gallant Rifle Battery (45 cap)');
});

test('places without codes', () => {
  assert.equal(plainPlace('Stanton4 NewBabbage'), 'New Babbage');
  assert.equal(plainPlace('Stanton4_NewBabbage'), 'New Babbage');
  assert.equal(plainPlace('microTech Jurisdiction'), 'microTech Jurisdiction');
  assert.equal(plainPlace('RR_MIC_LEO'), undefined);
  for (const none of ['Unknown', '', undefined, '990905318651']) assert.equal(plainPlace(none), undefined);
});

test('what we do not know is left out, never named', async () => {
  const death = (data: any, id: string) => ({ id, type: 'death', timestamp: new Date().toISOString(), data });
  const show = async (data: any, id: string) => { await fromServer(death(data, id)); return (await rows()).find((e) => e.id === id); };
  const nobody = { killers: [{ handle: 'Unknown' }], victims: [{ handle: 'Unknown' }], specificDeathType: 'Unknown' };
  const a = await show({ ...nobody, location: 'Stanton4 NewBabbage' }, 'd1');
  assert.equal(quietDeathLine(a), 'Death near New Babbage');
  const b = await show({ killers: [{ handle: 'Unknown' }], victims: [{ handle: 'Somebody_Else' }], specificDeathType: 'Unknown', location: 'Unknown' }, 'd2');
  assert.equal(quietDeathLine(b), 'Somebody_Else died');
  for (const e of [a, b]) assert.equal(soundKeyFor(e, { username: 'TestPilot', hasNpc: false }), null);
  assert.equal(await show(nobody, 'd3'), undefined, 'nobody, nowhere: no row');
  const mine = await show({ killers: [{ handle: 'Unknown' }], victims: [{ handle: 'TestPilot' }], specificDeathType: 'Unknown' }, 'd4');
  assert.equal(quietDeathLine(mine), undefined, "the player's own death keeps its card");
  assert.equal(mine.eventDescription, 'TestPilot died');
  const partly = await show({ killers: [], victims: [{ handle: 'Third_Pilot' }], specificDeathType: 'Combat', vehicle: 'AEGS_Gladius' }, 'd5');
  assert.equal(partly.eventDescription, "Third_Pilot's AEGS Gladius was destroyed");
  for (const e of await rows()) assert.doesNotMatch(e.eventDescription, /unknown/i);
});

test("an org mate's contract or party does not ring; a row the upgrade hid stays hidden", async () => {
  for (const type of ['mission_complete', 'mission_accepted', 'party_event']) {
    const id = `mate-${type}`;
    await fromServer({ id, type, timestamp: new Date().toISOString(), data: { playerHandle: 'Org_Mate', action: 'join', partyMember: 'X', missionName: 'Y' } });
    const e = (await rows()).find((r) => r.id === id);
    assert.equal(soundKeyFor(e, { username: 'TestPilot', hasNpc: false }), null, type);
  }
  const id = '5eed0000-0000-4000-8000-0000000000ee';
  const copy = { id, type: 'reward_earned', timestamp: new Date().toISOString(), data: { reward: 'Scrip', playerHandle: 'TestPilot' } };
  const db = new Database(path.join(dir, 'data', 'events.db'));
  db.prepare("INSERT INTO events (id, timestamp, event_data, is_player_involved, source, created_at, fingerprint, hidden) VALUES (?, 0, '{}', 0, 'local', 0, '', 1)").run(id);
  db.close();
  await fromServer(copy);
  assert.ok(!(await rows()).some((e) => e.id === id));
});

test('"load more" continues where the list ends', async () => {
  const all = (await rows()).map((e) => e.id);
  const next = await loadMoreEvents(5, 10);
  assert.deepEqual(next.events.map((e: any) => e.id), all.slice(10, 15));
  assert.ok(getCurrentEventStore());
});

test('cargo sales and aUEC sent go through the history into Spending (no wallet data: the sale is an estimate)', async () => {
  const before = getSpending(new Date('2026-12-19T12:00:00Z')).summary;
  await parseLogContent([
    '<2026-12-19T11:00:00.000Z> [Notice] <CEntityComponentCommodityUIProvider::SendCommoditySellRequest> Sending SShopCommoditySellRequest - playerId[200000000001] shopId[1] shopName[SCShop_Cargo_Office] kioskId[2] amount[48200] resourceGUID[00000000-0000-0000-0000-00000000c0de] autoLoading[1] quantity[16] transactionMode[CargoGrid] Cargo Box Data:  [boxSize[1] | unitAmount[16]] [Team_NAPU][Shops][UI]',
    '<2026-12-19T11:01:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "You sent Test_Friend: ',
    '<2026-12-19T11:01:00.000Z> 25000 aUEC',
    '<2026-12-19T11:01:00.000Z>  : " [12] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]',
  ].join('\n') + '\n', true);
  const { summary, recent } = getSpending(new Date('2026-12-19T12:00:00Z'));
  assert.equal(summary.incomeEstimate.all - before.incomeEstimate.all, 48200);
  assert.equal(summary.income.all, before.income.all, 'not confirmed by a wallet: not income');
  assert.equal(summary.all - before.all, 25000, 'aUEC sent is spending');
  const sale = recent.find((e) => e.eventData?.action === 'sell');
  assert.equal(feedRow(sale!)!.title, 'Sold cargo (16 SCU)');
  assert.match(feedRow(sale!)!.detail, /not confirmed/);
  assert.ok(recent.some((e) => e.eventType === 'funds_transfer'));
});

test('5.0.205 contract end: the log result and the server copy are one titled row; the server copy alone still shows', async () => {
  const M = 'aaaaaaaa-0000-4000-8000-00000000c0de';
  const at = new Date(Date.now() - 60_000);
  const ts = (ms: number) => `<${new Date(at.getTime() + ms).toISOString()}>`;
  await parseLogContent([
    `${ts(0)} [Notice] <EndMission> Ending mission for player. MissionId[${M}] Player[TestPilot] PlayerId[200000000001] CompletionType[Complete] Reason[Mission Ended] [Team_MissionFeatures][Missions]`,
    `${ts(7)} [Notice] <SHUDEvent_OnNotification> Added notification "Sample Bounty Sweep: " [13] to queue. New queue size: 1, MissionId: [${M}], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]`,
    '',
  ].join('\n'), false);
  await fromServer({ id: '5eed0000-0000-4000-8000-0000000000e1', type: 'mission_ended', timestamp: at.toISOString(), data: { playerHandle: 'TestPilot', missionId: M, missionState: 'completed', contractName: 'CB_Internal_Name' } });
  const done = (await rows()).filter((e) => e.missionId === M);
  assert.equal(done.length, 1, JSON.stringify(done.map((e) => e.eventDescription)));
  assert.equal(done[0].eventType, 'mission_complete');
  assert.equal(done[0].eventDescription, 'Contract Complete: Sample Bounty Sweep');
  assert.deepEqual([done[0].metadata.source.local, done[0].metadata.source.server], [true, true]);
  assert.equal(feedRow(done[0]).title, 'Sample Bounty Sweep');

  const alone = serverEventToClient({ id: 'm2', type: 'mission_ended', timestamp: at.toISOString(), data: { playerHandle: 'TestPilot', missionId: 'x', missionState: 'completed' } }, 'TestPilot')!;
  assert.equal(alone.eventType, 'mission_complete');
  assert.equal(alone.eventDescription, 'Contract Complete');
  assert.equal(serverEventToClient({ id: 'm3', type: 'mission_ended', data: { missionState: 'MISSION_STATE_ABANDONED' } }, 'TestPilot'), null);
});

test("contract end: an org mate's copy says whose it is; an old-style titled row and its end marker stay one row", async () => {
  const mate = serverEventToClient({ id: 'm4', type: 'mission_ended', timestamp: new Date().toISOString(), data: { playerHandle: 'Org_Mate', missionId: 'y', missionState: 'completed' } }, 'TestPilot')!;
  assert.equal(mate.eventDescription, 'Org_Mate: Contract Complete');
  assert.equal(soundKeyFor(mate, { username: 'TestPilot', hasNpc: false }), null, 'no sound for somebody else');

  const M = 'bbbbbbbb-0000-4000-8000-00000000c0de';
  const at = new Date(Date.now() - 30_000).toISOString();
  await fromServer({ id: '5eed0000-0000-4000-8000-0000000000e2', type: 'mission_complete', timestamp: at, data: { playerHandle: 'TestPilot', missionId: M, missionName: 'Sample Escort' } });
  await fromServer({ id: '5eed0000-0000-4000-8000-0000000000e3', type: 'mission_ended', timestamp: at, data: { playerHandle: 'TestPilot', missionId: M, missionState: 'completed' } });
  const done = (await rows()).filter((e) => e.missionId === M);
  assert.equal(done.length, 1, JSON.stringify(done.map((e) => e.eventDescription)));
  assert.equal(done[0].eventDescription, 'Contract Complete: Sample Escort');
});

test("the server's id stays with a local event when its copy comes back", () => {
  const id = '11111111-2222-3333-4444-555555555555';
  const local = { id: 'env_death_TestPilot_1', timestamp: '2026-12-23T10:00:00.000Z', killers: ['Unknown'], victims: ['TestPilot'], deathType: 'Unknown', eventType: 'death', metadata: { source: { local: true, server: false, external: false } } } as any;
  const copy = serverEventToClient({ id, correlationId: local.id, type: 'death', timestamp: local.timestamp, data: { victims: ['TestPilot'], location: 'Orison' } }, 'TestPilot')!;
  assert.equal(copy.serverId, id);
  assert.equal(mergeSameMoment(local, copy).serverId, id);
  // the parser reading it again does not take it away
  assert.equal(mergeSameMoment(mergeSameMoment(local, copy), local).serverId, id);
  // the server's copy first
  assert.equal(mergeSameMoment(copy, local).serverId, id);
  assert.equal(serverEventToClient({ id: 'not-a-uuid', type: 'death', data: { victims: ['TestPilot'] } }, null)!.serverId, undefined);
});

test("a place the server found out of date takes the place of the log's carried one", () => {
  const local = { id: 'vd410_1_2', timestamp: '2026-12-23T10:00:00.000Z', killers: ['TestPilot'], victims: ['Test_Bo'], deathType: 'Combat', location: 'Stanton4 NewBabbage', metadata: { source: { local: true, server: false, external: false } } } as any;
  const copy = (data: object) => serverEventToClient({ id: '11111111-2222-3333-4444-555555555556', correlationId: local.id, type: 'vehicle_destruction', timestamp: local.timestamp, data: { killers: ['TestPilot'], victims: ['Test_Bo'], ...data } }, 'TestPilot')!;
  const settled = mergeSameMoment(local, copy({ location: 'microTech', placeSettled: true }));
  assert.equal(settled.location, 'microTech');
  // the parser reading the line again does not bring the old city back
  assert.equal(mergeSameMoment(settled, local).location, 'microTech');
  // nothing certain: no place
  assert.equal(mergeSameMoment(local, copy({ placeSettled: true })).location, '');
  // an ordinary copy still leaves this PC's own log its place
  assert.equal(mergeSameMoment(local, copy({ location: 'microTech' })).location, 'Stanton4 NewBabbage');
});
