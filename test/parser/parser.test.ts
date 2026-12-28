/**
 * Game.log parser tests for Star Citizen 4.10.200. Run with:  npm run test:parser
 * Fixtures in ./fixtures are verbatim log lines (local handle redacted to <player>); only the lines each test needs.
 * Electron-bound modules are stubbed (see run.mjs); processKillEvent calls are captured in `emitted`.
 */
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { linuxSettingsFix } from '../../electron/modules/linux-game-paths.ts';
import { fileURLToPath } from 'node:url';
import { parseLogContent, oldLogReader, getCurrentUsername, resetParserState, PARSER_PATTERNS, PARSER_PATTERN_META } from '../../electron/modules/log-parser.ts';
import { emitted, clearEmitted, deaths } from './stubs/stubs';
import { Sc50LogTracker, prettyPlace } from '../../electron/modules/sc50-log-events.ts';
import { withoutPlaceholder } from '../../shared/placeholder.ts';
import { shipWords, hitWords } from '../../shared/kill-words.ts';
import { healedAt, medicalBedIsTheirs, ownHealth, OwnHealth } from '../../electron/modules/medical-bed.ts';
import { needlesOf, finds } from '../../electron/modules/line-match.ts';

const fixtureDir = process.env.PARSER_FIXTURES ?? path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures'); // run.mjs sets it (the bundle lives in a different folder)
const fx = (name: string) => fs.readFileSync(path.join(fixtureDir, name), 'utf8').replace(/\r\n/g, '\n');
const parse = (content: string) => parseLogContent(content, true);
const events = () => emitted.map(e => e.event);
const GEID = '200000000001';

beforeEach(() => {
  resetParserState();
  clearEmitted();
});

async function login() {
  await parse(fx('login.txt'));
}

test('<Vehicle Destroyed>: 13/13 fixture lines (N1 + N2) match the pattern', () => {
  const lines = [...fx('vehicle-destroyed-n1.txt').split('\n'), ...fx('vehicle-destroyed-n2.txt').split('\n')].filter(Boolean);
  assert.equal(lines.length, 13);
  const matched = lines.filter(l => PARSER_PATTERNS.vehicleDestroyed.test(l));
  assert.equal(matched.length, 13);
  const g = lines[0].match(PARSER_PATTERNS.vehicleDestroyed)!.groups!;
  assert.ok(g.ownerId && g.killerId && g.reason && g.vehicleClass);
});

test('login line captures the local GEID and handle', async () => {
  assert.match(fx('login.txt'), new RegExp(`geid ${GEID}`));
  const g = fx('login.txt').match(PARSER_PATTERNS.loginGeid)!.groups!;
  assert.equal(g.geid, GEID);
  assert.equal(g.name, '<player>');
});

test('3 Combat NPC kills credit the local player; third-party wrecks are ignored', async () => {
  await login();
  await parse(fx('vehicle-destroyed-n1.txt'));
  await parse(fx('vehicle-destroyed-n2.txt'));
  const kills = events().filter(e => e.eventData?.reason === 'Combat');
  assert.equal(kills.length, 3);
  for (const k of kills) {
    assert.deepEqual(k.killers, ['<player>']);
    assert.equal(k.eventData.isNpcTarget, true);
    assert.equal(k.eventData.ownerGeid, '0');
    assert.equal(k.eventData.killerGeid, GEID);
    assert.equal(k.deathType, 'Combat');
    assert.equal(k.victims[0], k.eventData.vehicleClass);
    assert.match(k.eventData.vehicleClass, /_PU_AI_/);
    assert.equal(k.eventData.detectionMethod, 'vehicle_destroyed_4_10');
  }
  // 3 kills + 1 own loss; the 9 other lines are other players' crashes / self-destructs
  assert.equal(emitted.length, 4);
});

test('own C8R crash yields an own-loss with no killer credited', async () => {
  await login();
  await parse(fx('vehicle-destroyed-n2.txt'));
  const loss = events().find(e => e.eventData?.vehicleClass === 'ANVL_C8R_Pisces');
  assert.ok(loss, 'own loss event emitted');
  assert.deepEqual(loss.victims, ['<player>']);
  assert.deepEqual(loss.killers, ['Environment']);
  assert.equal(loss.deathType, 'Collision');
  assert.equal(loss.eventData.reason, 'Collision');
  assert.equal(loss.eventData.isNpcTarget, false);
  assert.equal(loss.eventData.collisionWith, undefined);
  assert.ok(!events().some(e => e.killers.includes('<player>') && e.eventData?.reason !== 'Combat'), 'no kill credited for non-Combat');
});

test('Collision blamed on another player is not credited; SelfDestruct and unknown owners are skipped', async () => {
  await login();
  const own = (reason: string, killer: string, killerId: string) =>
    `<2026-11-12T20:00:00.000Z> [Notice] <Vehicle Destroyed> Vehicle 'AEGS_Sabre_1' [1] class 'AEGS_Sabre' (owner player [${GEID}], driver [0]) destroyed: reason [${reason}] level [0] -> [2] flags [4066] killer '${killer}' [${killerId}] authority [0] [Team_CGP4][Vehicle]\n`;
  await parse(own('Collision', 'crt', '203604417626'));
  let ev = events().at(-1);
  assert.deepEqual(ev.killers, ['Environment']);
  assert.equal(ev.eventData.collisionWith, 'crt');
  clearEmitted();
  await parse(own('SelfDestruct', 'AEGS_Sabre_1', '1').replace("[0], driver", "[0], driver"));
  ev = events().at(-1);
  assert.deepEqual(ev.killers, ['Self-Destruct']);
  assert.deepEqual(ev.victims, ['<player>']);
  clearEmitted();
  // Combat by another player on the local player's ship: killer credited to them, victim is us
  await parse(own('Combat', 'SomePirate', '555'));
  ev = events().at(-1);
  assert.deepEqual(ev.killers, ['SomePirate']);
  assert.deepEqual(ev.victims, ['<player>']);
});

test('SelfDestruct with another killer named is a kill by that killer (security turrets); the death that follows keeps it', async () => {
  await login();
  const line = (killer: string, killerId: string) =>
    `<2026-01-02T03:04:05.000Z> [Notice] <Vehicle Destroyed> Vehicle 'RSI_Scorpius_9000000000001' [9000000000001] class 'RSI_Scorpius' (owner player [${GEID}], driver [0]) destroyed: reason [SelfDestruct] level [0] -> [2] flags [2022] killer '${killer}' [${killerId}] authority [0] [Team_CGP4][Vehicle]\n`;
  const death = `<2026-01-02T03:04:05.080Z> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor '<player>' [${GEID}] ejected from zone 'RSI_Scorpius_9000000000001' [9000000000001] to zone 'Stanton2_Orison' [9000000000003] due to previous zone being in a destroyed vehicle with detached interior. [Team_ActorFeatures][Actor]\n`;

  await parse(line('AIModule_Unmanned_PU_SecurityNetwork_9000000000002', '9000000000002'));
  let ev = events().at(-1);
  assert.deepEqual(ev.killers, ['AIModule_Unmanned_PU_SecurityNetwork_9000000000002']);
  assert.deepEqual(ev.victims, ['<player>']);
  assert.equal(ev.deathType, 'Combat');
  assert.equal(ev.weapon, 'Combat');
  assert.equal(ev.eventData.reason, 'SelfDestruct', 'the game\'s own word is kept');
  await parse(death);
  assert.equal(events().length, 2, 'the death names the place and re-sends the same loss');
  for (const e of events()) assert.deepEqual(e.killers, ['AIModule_Unmanned_PU_SecurityNetwork_9000000000002']);
  assert.ok(!events().some(e => e.killers.includes('Self-Destruct')));

  // Real self-destructs: no killer, the ship itself, its owner, or the local player by name
  for (const [killer, id] of [['unknown', '0'], ['none', '0'], ['', '0'], ['RSI_Scorpius_9000000000001', '9000000000001'], ['<player>', GEID], ['<player>', '9000000000009']]) {
    resetParserState(); clearEmitted(); await login();
    await parse(line(killer, id));
    ev = events().at(-1);
    assert.deepEqual(ev.killers, ['Self-Destruct'], `killer '${killer}' [${id}]`);
    assert.equal(ev.deathType, 'Hard');
    assert.equal(ev.weapon, 'SelfDestruct');
  }
});

test('Linux: Star Citizen in a fake Wine prefix is found, and a line from its Game.log is parsed', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-wine-'));
  const live = path.join(home, 'Games', 'star-citizen', 'drive_c', 'Program Files', 'Roberts Space Industries', 'StarCitizen', 'LIVE');
  fs.mkdirSync(path.join(live, 'Bin64'), { recursive: true });
  const kill = `<2026-01-02T03:04:05.000Z> [Notice] <Vehicle Destroyed> Vehicle 'ANVL_Gladiator_PU_AI_9000000000001' [9000000000001] class 'ANVL_Gladiator_PU_AI' (owner player [0], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [2022] killer '<player>' [${GEID}] authority [0] [Team_CGP4][Vehicle]\n`;
  fs.writeFileSync(path.join(live, 'Game.log'), fx('login.txt') + kill);
  // what an older version saved on Linux: the Windows default
  const fix = await linuxSettingsFix({ gameRoot: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen', migrated: true, logFilePath: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log' }, { home, env: {} });
  assert.ok(fix && fix.found);
  assert.equal(fix.logPath, path.join(live, 'Game.log'));
  await parse(fs.readFileSync(fix.logPath, 'utf8'));
  const k = events().find(e => e.eventData?.reason === 'Combat');
  assert.ok(k, 'the kill from the Wine Game.log was parsed');
  assert.deepEqual(k.killers, ['<player>']);
  assert.equal(k.eventData.vehicleClass, 'ANVL_Gladiator_PU_AI');
});

test('shop: request + Success in one parse call pairs into one purchase', async () => {
  await login();
  await parse(fx('shop-buy-success-req.txt') + fx('shop-buy-success-resp.txt'));
  const shop = events().filter(e => e.eventType === 'shop_transaction');
  assert.equal(shop.length, 1);
  const d = shop[0].eventData;
  assert.equal(d.action, 'buy');
  assert.equal(d.shopName, 'SCShop_Centermass_NewBabbage');
  assert.equal(d.shopDisplayName, 'Centermass New Babbage');
  assert.equal(d.item, 'behr_lmg_ballistic_01_mag');
  assert.equal(d.quantity, 45);
  assert.equal(d.price, 23400);
  assert.equal(d.currency, 'UEC');
  assert.equal(d.result, 'Success');
});

test('shop: request and response split across two parse calls still pair', async () => {
  await login();
  await parse(fx('shop-standard-req.txt'));
  assert.equal(emitted.length, 0, 'a request alone is not a purchase');
  await parse(fx('shop-standard-resp.txt'));
  assert.equal(emitted.length, 1);
  assert.equal(events()[0].eventData.item.length > 0, true);
  assert.equal(events()[0].eventData.currency, 'UEC');
});

test('shop: InsuffientStock yields nothing (same call and split across calls), and does not poison later pairs', async () => {
  await login();
  await parse(fx('shop-insufficient-req.txt') + fx('shop-insufficient-resp.txt'));
  assert.equal(emitted.length, 0);
  await parse(fx('shop-insufficient-req.txt'));
  await parse(fx('shop-insufficient-resp.txt'));
  assert.equal(emitted.length, 0);
  await parse(fx('shop-buy-success-req.txt'));
  await parse(fx('shop-buy-success-resp.txt'));
  assert.equal(emitted.length, 1);
});

test('shop: rental pairs on Success and uses offering', async () => {
  await login();
  await parse(fx('shop-rental-req.txt'));
  await parse(fx('shop-rental-resp.txt'));
  const ev = events().find(e => e.eventType === 'shop_transaction');
  assert.ok(ev);
  assert.equal(ev.eventData.action, 'rent');
  assert.equal(ev.eventData.item, 'RSI_Lynx');
  assert.equal(ev.eventData.offering, 0);
  assert.equal(ev.eventData.quantity, undefined);
});

test('shop: a response arriving far after the request does not pair', async () => {
  await login();
  const req = fx('shop-buy-success-req.txt');
  const resp = fx('shop-buy-success-resp.txt').replace('2026-11-13T19:05:52.726Z', '2026-11-13T19:06:52.726Z');
  await parse(req + resp);
  assert.equal(emitted.length, 0);
});

test('objective complete: title split across two lines is captured (pre-existing bug fix)', async () => {
  const text = fx('objective-complete.txt');
  const m = text.split('\n')[0].match(PARSER_PATTERNS.missionObjectiveComplete);
  assert.equal(m?.groups?.objectiveText, 'Go to Asteroid Mining Base');
  await login();
  await parse(text);
  const ev = events().find(e => e.eventType === 'objective_update');
  assert.ok(ev);
  assert.equal(ev.objectiveText, 'Go to Asteroid Mining Base');
  assert.match(ev.eventDescription, /Objective Complete/);
  // single-line form still works
  const single = '<2026-11-12T21:00:00.000Z> [Notice] <SHUDEvent_OnNotification> Added notification "Objective Complete: Defeat Hostile Ship: " [5] to queue.';
  assert.equal(single.match(PARSER_PATTERNS.missionObjectiveComplete)?.groups?.objectiveText, 'Defeat Hostile Ship');
});

test('party invite: inviter comes from the previous line, also across parse calls', async () => {
  const [title, body] = fx('party-invite.txt').split('\n').filter(Boolean);
  await login();
  await parse(title + '\n' + body + '\n');
  let inv = events().filter(e => e.eventType === 'party_invite');
  assert.equal(inv.length, 1);
  assert.equal(inv[0].partyMember, 'Axel-Sinclair');
  clearEmitted();
  await parse(title + '\n');
  await parse(body + '\n');
  inv = events().filter(e => e.eventType === 'party_invite');
  assert.equal(inv.length, 1);
  assert.equal(inv[0].partyMember, 'Axel-Sinclair');
  clearEmitted();
  // an unrelated line between title and body clears the state: no invite without a known inviter
  await parse(title + '\n<2026-10-09T19:04:43.600Z> [Notice] <Something Else> noise\n' + body + '\n');
  assert.equal(events().filter(e => e.eventType === 'party_invite').length, 0);
});

test('names are captured in full: Axel-Sinclair and spaced names', async () => {
  const [joined, left] = fx('channel-others.txt').split('\n').filter(Boolean);
  assert.equal(joined.match(PARSER_PATTERNS.channelOtherJoined)?.groups?.playerName, 'Axel-Sinclair');
  const lm = left.match(PARSER_PATTERNS.voipChannelLeft)?.groups;
  assert.equal(lm?.playerName, 'Axel-Sinclair');
  assert.equal(lm?.channelName, 'RSI Galaxy : <player>');
  const leftParty = '<2026-10-09T20:02:18.913Z> Captain Smokey has left the party.: " [34] to queue. New queue size: 2';
  assert.equal(leftParty.match(PARSER_PATTERNS.partyMemberLeft)?.groups?.playerName, 'Captain Smokey');
  const conn = '<2026-10-09T20:02:18.913Z> Axel-Sinclair connected.: " [34] to queue. New queue size: 2';
  assert.equal(conn.match(PARSER_PATTERNS.partyMemberConnected)?.groups?.playerName, 'Axel-Sinclair');
  await login();
  await parse(joined + '\n' + left + '\n');
  const voip = events().filter(e => e.eventType === 'voip_channel');
  assert.equal(voip.length, 2);
  assert.equal(voip[0].partyMember, 'Axel-Sinclair');
  assert.equal(voip[0].eventData.action, 'joined');
  assert.equal(voip[0].eventData.shipName, 'RSI Galaxy');
  assert.equal(voip[0].eventData.shipOwner, '<player>');
  assert.equal(voip[0].eventData.self, false);
  assert.equal(voip[1].partyMember, 'Axel-Sinclair');
  assert.equal(voip[1].eventData.action, 'left');
});

test('own ship channel join', async () => {
  await login();
  await parse(fx('channel-self.txt'));
  const voip = events().filter(e => e.eventType === 'voip_channel');
  assert.equal(voip.length, 1);
  assert.equal(voip[0].eventData.self, true);
  assert.equal(voip[0].eventData.action, 'joined');
  assert.equal(voip[0].eventData.shipName, 'RSI Galaxy');
});

test('mission comms tags attach organization/type to the mission event', async () => {
  await login();
  await parse(fx('comms-tags.txt'));
  const ev = events().find(e => e.eventType === 'mission_accepted');
  assert.ok(ev);
  assert.equal(ev.missionOrganization, 'Navy.Baramsco');
  assert.equal(ev.missionType, 'WaveAttack.SingleTarget');
});

test('objective progress is de-duplicated by id + text and template text is cleaned', async () => {
  await login();
  const raw = fx('objective-progress.txt');
  await parse(raw);
  const prog = events().filter(e => e.eventType === 'objective_update');
  const keys = new Set(raw.split('\n').filter(Boolean).map(l => {
    const g = l.match(PARSER_PATTERNS.objectiveProgress)!.groups!;
    return `${g.objectiveId}|${g.text}`;
  }));
  assert.equal(prog.length, keys.size);
  assert.ok(keys.size < raw.split('\n').filter(Boolean).length, 'fixture contains a duplicate');
  for (const p of prog) assert.ok(!/%ls|~mission/.test(p.objectiveText));
  // same lines again in a later chunk: still nothing new
  const before = emitted.length;
  await parse(raw);
  assert.equal(emitted.length, before);
});

test('reward, emergency services, zones, quantum travel, own status effects', async () => {
  await login();
  await parse(fx('reward.txt'));
  assert.equal(events().find(e => e.eventType === 'reward_earned')?.eventData.reward, 'MG Scrip');
  await parse(fx('emergency.txt'));
  assert.equal(events().filter(e => e.eventType === 'emergency_services').length, 1);
  await parse(fx('zones.txt'));
  const zones = events().filter(e => e.eventType === 'location_change');
  assert.deepEqual(zones.map(z => [z.eventData.zoneType, z.eventData.action]), [['armistice', 'enter'], ['private_property', 'leave']]);
  await parse(fx('quantum.txt'));
  const qt = events().filter(e => e.eventType === 'quantum_travel');
  assert.deepEqual(qt.map(q => q.eventData.phase), ['selected', 'arrived']);
  assert.equal(qt[0].destination, 'Microtech', 'readable name instead of the raw OOC_ id');
  assert.equal(qt[0].eventData.destinationRaw, 'OOC_Stanton_4_Microtech');
  assert.equal(qt[1].eventData.to, 'Microtech');
  assert.equal(qt[0].eventData.vehicle, 'RSI_Galaxy_927281380301');
  await parse(fx('status-effect.txt')); // second line names another player: ignored
  const st = events().filter(e => e.eventType === 'status_effect');
  assert.equal(st.length, 1);
  assert.equal(st[0].eventData.effect, 'Dehydrated');
});

test('PARSER_PATTERN_META covers every PARSER_PATTERNS entry with a valid status', () => {
  const names = Object.keys(PARSER_PATTERNS);
  assert.deepEqual(names.filter(n => !(n in PARSER_PATTERN_META)), []);
  assert.deepEqual(Object.keys(PARSER_PATTERN_META).filter(n => !(n in PARSER_PATTERNS)), []);
  for (const n of names) assert.ok(['active', 'sunset', 'unverified'].includes(PARSER_PATTERN_META[n].status), n);
  assert.equal(PARSER_PATTERN_META.incap.status, 'unverified');
  assert.equal(PARSER_PATTERN_META.newVehicleDestroyed.status, 'unverified');
  for (const n of ['kill', 'environmentDeath', 'vehicleDestruction', 'corpseLog']) assert.equal(PARSER_PATTERN_META[n].status, 'sunset', n);
  assert.equal(PARSER_PATTERN_META.vehicleDestroyed.status, 'active');
});

// ---------------------------------------------------------------------------------------------
// SC 5.0 (PTU 5.0.202, build 13248297) — fixtures *-50.txt are verbatim lines, handles redacted
// ---------------------------------------------------------------------------------------------

const lines50 = (name: string) => fx(name).split('\n').filter(Boolean);
/** Local events straight from the tracker (local-only: the server derives its own from the raw chunks). */
function track(names: string[], user = '<player>') {
  const t = new Sc50LogTracker();
  const outs = names.flatMap(n => lines50(n)).flatMap(l => t.handle(l, user).out);
  outs.push(...t.flushLoadout());
  return { t, local: outs.filter(o => o.local).map(o => o.local!) };
}

test('5.0 bug 1: "Entered Monitored Space" is not a jurisdiction; Entered/Exited both handled', async () => {
  await login();
  await parse(fx('monitored-space-50.txt'));
  const loc = events().filter(e => e.eventType === 'location_change');
  assert.ok(!loc.some(e => /Monitored Space/.test(e.location ?? '')), 'never sets location "Monitored Space"');
  const ms = loc.filter(e => e.eventData?.zoneType === 'monitored_space');
  assert.deepEqual(ms.map(e => e.eventData.action), ['enter', 'leave']);
  const jur = loc.filter(e => e.eventData?.zoneType === 'jurisdiction');
  assert.deepEqual(jur.map(e => e.eventDescription), ['Entered Ungoverned Jurisdiction', "Entered People's Alliance Jurisdiction"]);
  assert.ok(!PARSER_PATTERNS.jurisdictionEntered.test(lines50('monitored-space-50.txt')[0]));
});

test('5.0 bug 5: gameVersion pattern matches the 5.0 command line and is marked active', () => {
  const m = fx('version-50.txt').match(PARSER_PATTERNS.gameVersion);
  assert.equal(m?.groups?.gameversion, '500-13248297');
  assert.equal(PARSER_PATTERN_META.gameVersion.status, 'active');
});

test('5.0 bug 2: patterns marked active all have a handler; never-seen ones are honest', () => {
  for (const n of ['fatalCollision', 'missionEnded', 'memberLeftNotif', 'refuelRequest', 'missionObjectiveWithdrawn']) {
    assert.notEqual(PARSER_PATTERN_META[n].status, 'active', n);
  }
  for (const n of ['attachmentReceived', 'monitoredSpace', 'qtFuelRequest', 'qtStartLocation', 'hangarRequest']) {
    assert.equal(PARSER_PATTERN_META[n].status, 'active', n);
  }
  assert.equal(PARSER_PATTERN_META.actorStateDead.status, 'sunset');
});

test('5.0 quantum trip (bug 4 + addition 2): names instead of entity ids, obstructed, other ships ignored', async () => {
  await login();
  await parse(fx('qt-trip-obstructed-50.txt'));
  const qt = events().filter(e => e.eventType === 'quantum_travel');
  assert.deepEqual(qt.map(q => q.eventData.phase), ['selected', 'route_planned', 'obstructed'], 'the Polaris arrival is another ship: ignored');
  for (const q of qt) assert.ok(!/\d{9,}/.test(q.eventDescription), `no raw entity id in "${q.eventDescription}"`);
  assert.equal(qt[0].destination, 'Nyx I', "Planet 'nyx1' (entity 877480122483) resolves the target id");
  assert.equal(qt[1].eventDescription, 'Quantum route from Levski to Nyx I');
  assert.equal(qt[1].eventData.fuel, 696301);
  assert.match(qt[2].eventDescription, /blocked to Nyx I/);

  assert.deepEqual(qt[1].eventData, { phase: 'route_planned', from: 'Levski', to: 'Nyx I', fuel: 696301, vehicle: 'RSI_Galaxy_877609015558' });
});

test('5.0 quantum trip: own arrival with from/to and duration; other users\' QT errors never rename our target', () => {
  const { local } = track(['qt-trip-arrived-50.txt']);
  const arrived = local.find(l => l.eventData.phase === 'arrived')!;
  assert.ok(arrived, 'arrived');
  assert.equal(arrived.eventData.from, 'Levski');
  assert.equal(arrived.eventData.to, 'Nyx I');
  assert.equal(arrived.eventData.durationSec, 199);
  assert.equal(arrived.description, 'Quantum travel complete from Levski to Nyx I');
  assert.equal(arrived.timestamp, '2026-11-21T22:03:58.639Z');
  // the "Aligned Target: Nyx1" line belongs to Pilot1, not to us
  const t2 = track(['qt-trip-arrived-50.txt'], 'Pilot1');
  assert.ok(t2.local.filter(l => l.eventType === 'quantum_travel').every(l => l.destination === 'Nyx I'));
});

test('5.0 quantum: our own "Aligned Target" names the destination', () => {
  const t = new Sc50LogTracker();
  const sel = lines50('qt-trip-arrived-50.txt').filter(l => /Selected Quantum Target|Requested Fuel/.test(l));
  for (const l of sel) t.handle(l, '<player>');
  t.handle(lines50('qt-own-aligned-50.txt')[0], '<player>');
  const out = t.handle(lines50('qt-trip-arrived-50.txt').find(l => /Quantum Drive Arrived/.test(l))!, '<player>').out;
  assert.equal(out[0].local!.eventData.to, 'Hub');
});

test('prettyPlace: readable names, bare ids hidden', () => {
  assert.equal(prettyPlace('Nyx_Levski'), 'Levski (Nyx)');
  assert.equal(prettyPlace('sector_ht_a_swamp_001 (Northern Reach)'), 'Northern Reach');
  assert.equal(prettyPlace("location_ht_a_habitation_m_hubremote_001 (Ozaki's Central)"), "Ozaki's Central");
  assert.equal(prettyPlace('OOC_Stanton_4_Microtech'), 'Microtech');
  assert.equal(prettyPlace('nyx1'), 'Nyx I');
  assert.equal(prettyPlace('877562123546'), undefined);
});

test('5.0 addition 1: Incapacitated HUD notification → local event (the server stores the log player_downed)', async () => {
  await login();
  await parse(fx('incap-50.txt'));
  const inc = events().filter(e => e.eventType === 'incapacitated');
  assert.equal(inc.length, 1, 'the echo line does not double it');
  assert.equal(inc[0].timestamp, '2026-11-21T17:23:34.951Z');
});

test('5.0 addition 3: ship delivery — at spawn time, hangar name from the wrapped line, fleet size', async () => {
  await login();
  await parse(fx('hangar-50.txt'));
  const h = events().filter(e => e.eventType === 'hangar');
  // "Hangar Request Completed" (21:59:14) is the ATC request after boarding: local only
  assert.deepEqual(h.map(e => e.eventData.action), ['retrieved', 'atc_request_completed']);
  assert.equal(h[0].timestamp, '2026-11-21T21:54:23.138Z', 'delivered when the ship spawns');
  assert.equal(h[0].eventData.hangar, 'XL Hangar');
  assert.equal(h[0].eventData.vehicleId, '877604806898');
  assert.equal(h[0].eventData.fleetSize, 55);
  // the hangar name must never leak the handle; someone else's hangar name is dropped
  assert.ok(!JSON.stringify(track(['hangar-50.txt']).local).includes('<player>'));
  // a later single-vehicle query ("0 out of 1") does not shrink the fleet
  const t = new Sc50LogTracker();
  const ls = lines50('hangar-50.txt');
  t.handle(ls[0], '<player>');
  t.handle(ls[0].replace('55 entitlements out of 55', '0 entitlements out of 1'), '<player>');
  const outs = ls.slice(1).flatMap(l => t.handle(l, '<player>').out);
  assert.equal(outs[0].local!.eventData.fleetSize, 55);
  const other = track(['hangar-50.txt'], 'SomeoneElse').local;
  assert.equal(other[0].eventData.hangar, undefined);
});

test('5.0 hangar: "Joined hangar queue." (real line from LIVE 4.x) → hangar_queued', () => {
  const t = new Sc50LogTracker();
  const out = t.handle('<2026-03-26T21:06:59.578Z> [Notice] <SHUDEvent_OnNotification> Added notification "Joined hangar queue.', '<player>').out;
  assert.equal(out[0].local!.eventData.action, 'queued');
});

test('5.0 addition 4: readable location from RequestLocationInventory (own player only, numeric Update Inventory Location ignored)', async () => {
  await login();
  await parse(fx('location-inventory-50.txt'));
  const loc = events().filter(e => e.eventData?.zoneType === 'inventory_location');
  assert.deepEqual(loc.map(e => e.location), ['Levski (Nyx)', 'Northern Reach', "Ozaki's Central"]);
  assert.deepEqual(track(['location-inventory-50.txt']).local.map(l => [l.eventType, l.location]), [
    ['location_change', 'Levski (Nyx)'], ['location_change', 'Northern Reach'], ['location_change', "Ozaki's Central"]]);
  assert.equal(track(['location-inventory-50.txt'], 'SomeoneElse').local.length, 0);
});

test('5.0 addition 5: medical bed and the loadout burst after spawn (counter)', async () => {
  await login();
  // The bed line is the player's own only when their health is seen to go up (medical-bed.ts).
  const at = Date.parse('2026-11-21T21:55:29.111Z');
  ownHealth.clear();
  ownHealth.record(at - 5_000, 40);
  ownHealth.record(at + 4_000, 100);
  await parse(fx('medical-bed-50.txt'));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(events().filter(e => e.eventType === 'medical').length, 1);
  assert.equal(events().find(e => e.eventType === 'medical')!.timestamp, '2026-11-21T21:55:29.111Z');
  ownHealth.clear();

  clearEmitted();
  await parse(fx('attachments-50.txt'));
  // burst still open at the end of the chunk; a later line closes it
  await parse('<2026-11-21T21:54:05.000Z> [Notice] <Something> unrelated\n');
  const lo = events().filter(e => e.eventType === 'loadout');
  assert.equal(lo.length, 1);
  assert.equal(lo[0].eventData.items, 6);
  assert.equal(lo[0].eventData.armorPieces, 5, "undersuit, arms, helmet, legs, torso");
});

test('5.0 quantum: own arrival without a selection this session is still reported (unknown origin); other ships are not', () => {
  const t = new Sc50LogTracker();
  const hangar = lines50('hangar-50.txt');
  for (const l of hangar) t.handle(l, '<player>'); // ship 877604806898 delivered to us
  const arrival = lines50('qt-trip-arrived-50.txt').find(l => /Quantum Drive Arrived/.test(l))!;
  const out = t.handle(arrival, '<player>').out.map(o => o.local!);
  assert.equal(out.length, 1);
  assert.equal(out[0].eventData.phase, 'arrived');
  assert.equal(out[0].eventData.from, undefined);
  assert.equal(out[0].eventData.durationSec, undefined);
  assert.equal(out[0].description, 'Quantum travel complete');
  // a nearby ship we never selected / owned
  const polaris = lines50('qt-trip-obstructed-50.txt').find(l => /Quantum Drive Arrived/.test(l))!;
  assert.equal(t.handle(polaris, '<player>').out.length, 0);
});

test('5.0 tracker compares handles case-insensitively', () => {
  const loc = track(['location-inventory-50.txt'], '<PLAYER>').local;
  assert.equal(loc.length, 3);
  const h = track(['hangar-50.txt'], '<Player>').local;
  assert.equal(h[0].eventData.hangar, 'XL Hangar');
  const t = new Sc50LogTracker();
  for (const l of lines50('qt-trip-arrived-50.txt').filter(l => /Selected Quantum Target|Requested Fuel/.test(l))) t.handle(l, '<PLAYER>');
  t.handle(lines50('qt-own-aligned-50.txt')[0], '<PLAYER>');
  const out = t.handle(lines50('qt-trip-arrived-50.txt').find(l => /Quantum Drive Arrived/.test(l))!, '<PLAYER>').out;
  assert.equal(out[0].local!.eventData.to, 'Hub');
});

// ---- Money: cargo trades and aUEC sent (made-up values) ----
test('cargo sale: recorded once no error came back within 30 s of later log lines, marked not confirmed', async () => {
  await login();
  await parse(fx('commodity-sell-50.txt'));
  assert.equal(events().filter(e => e.eventType === 'shop_transaction').length, 0, 'held while an error could still come');
  await parse(fx('later-line.txt'));
  const sale = events().filter(e => e.eventType === 'shop_transaction');
  assert.equal(sale.length, 1);
  const d = sale[0].eventData;
  assert.deepEqual([d.action, d.commodity, d.confirmed, d.price, d.quantity, d.currency], ['sell', true, false, 48200, 16, 'UEC']);
  assert.equal(sale[0].timestamp, '2026-12-18T20:10:00.100Z', "the request line's time");
});

test('cargo sale: an error response (other than WaitingForPendingResult) means no sale', async () => {
  await login();
  await parse(fx('commodity-sell-error-50.txt') + fx('later-line.txt'));
  assert.equal(events().filter(e => e.eventType === 'shop_transaction').length, 0);
  // WaitingForPendingResult is not a failure
  clearEmitted();
  resetParserState();
  await login();
  await parse(fx('commodity-sell-error-50.txt').replace('CargoRemovalFailed', 'WaitingForPendingResult') + fx('later-line.txt'));
  assert.equal(events().filter(e => e.eventType === 'shop_transaction').length, 1);
});

test('cargo buy: price and SCU (logged in cSCU), unconfirmed, not mixed up with a sale error', async () => {
  await login();
  await parse(fx('commodity-buy-50.txt') + fx('commodity-sell-error-50.txt') + fx('later-line.txt'));
  const buys = events().filter(e => e.eventType === 'shop_transaction' && e.eventData?.action === 'buy');
  assert.equal(buys.length, 1, 'the Selling error cancels the sale, not the buy');
  assert.deepEqual([buys[0].eventData.price, buys[0].eventData.quantity, buys[0].eventData.confirmed], [31500, 16, false]);
});

test('aUEC sent to another player: amount from the body line under "You sent <player>:"', async () => {
  await login();
  await parse(fx('funds-sent-50.txt'));
  const sent = events().filter(e => e.eventType === 'funds_transfer');
  assert.equal(sent.length, 1);
  assert.deepEqual([sent[0].eventData.amount, sent[0].eventData.to, sent[0].eventData.direction], [25000, 'Test_Friend', 'sent']);
});

test('cargo trades of another player id are not recorded', async () => {
  await login();
  await parse(fx('commodity-sell-50.txt').replace('playerId[200000000001]', 'playerId[200000000999]') + fx('later-line.txt'));
  assert.equal(events().filter(e => e.eventType === 'shop_transaction').length, 0);
});

test('5.0.205 contract completion: <EndMission> + the title-only banner make one titled mission_complete', async () => {
  await login();
  await parse(fx('mission-end-50.txt'));
  const done = events().filter(e => e.eventType === 'mission_complete');
  assert.ok(done.length >= 1);
  const ids = new Set(done.map(e => e.id));
  assert.equal(ids.size, 1, 'one row (the banner only updates it)');
  const last = done[done.length - 1];
  assert.equal(last.id, 'mission_complete_11111111-2222-4333-8444-555555555555');
  assert.equal(last.missionName, 'Sample Bounty Sweep');
  assert.match(last.eventDescription, /^Contract Complete: Sample Bounty Sweep \(12m 30s\)$/);
  assert.equal(last.missionDuration, 750);
  assert.equal(last.timestamp, '2026-11-30T14:12:35.000Z', 'the time of the result, not of the banner');
  assert.equal(last.eventData.detectionMethod, 'end_mission_5_0');
  const bp = events().filter(e => e.eventType === 'reward_earned');
  assert.equal(bp.length, 1);
  assert.equal(bp[0].eventData.reward, 'Sample Rifle Battery (40 cap)');
  assert.equal(bp[0].eventData.kind, 'blueprint');
});

test('5.0.205 contract completion: title from the banner when the contract was never seen; other players and unknown results are ignored', async () => {
  await login();
  await parse(fx('mission-end-untitled-50.txt'));
  const done = events().filter(e => e.eventType === 'mission_complete');
  assert.deepEqual(done.map(e => e.eventDescription), ['Contract Complete', 'Contract Complete: Sample Supply Raid']);
  assert.ok(done.every(e => e.id === 'mission_complete_66666666-7777-4888-9999-aaaaaaaaaaaa'));
  assert.ok(!events().some(e => /Some Other Banner/.test(e.eventDescription ?? '')), 'an Abandon result is not a completion');
  assert.ok(!events().some(e => e.eventType === 'mission_failed'), 'results never seen in a real log are not guessed');
});

test('insurance claim: a successful claim is one hangar row; a failed one is none', async () => {
  await login();
  await parse(fx('insurance-claim-50.txt'));
  const h = events().filter(e => e.eventType === 'hangar');
  assert.equal(h.length, 1);
  assert.equal(h[0].eventData.action, 'insurance_claim');
  assert.equal(h[0].eventData.expedited, false);
  assert.equal(h[0].timestamp, '2026-11-30T16:00:01.500Z');
});

test('5.0.205 quantum calibration by a crew member: one row, updated when it completes; your own says "You"', () => {
  const { local } = track(['qt-calibration-50.txt']);
  const cal = local.filter(e => e.eventData.phase === 'calibration');
  assert.equal(new Set(cal.map(e => e.id)).size, 2, 'Started + Complete share a row; the later own calibration is its own');
  assert.equal(cal[0].description, 'Crew_Mate is calibrating the quantum jump');
  assert.equal(cal[1].id, cal[0].id);
  assert.equal(cal[1].description, 'Crew_Mate calibrated the quantum jump');
  assert.equal(cal[1].timestamp, cal[0].timestamp);
  assert.equal(cal[2].description, 'You are calibrating the quantum jump');
  assert.equal(cal[2].eventData.self, true);
});

test('quantum cancel: a new target soon after is a change of plan; with none for a minute the route was cancelled', () => {
  const { local } = track(['qt-cancel-50.txt']);
  const cancelled = local.filter(e => e.eventData.phase === 'cancelled');
  assert.equal(cancelled.length, 1);
  assert.equal(cancelled[0].timestamp, '2026-11-30T16:05:00.000Z');
  assert.match(cancelled[0].description, /^Quantum route( to .+)? cancelled$/);
  assert.equal(local.filter(e => e.eventData.phase === 'selected').length, 2);
});

test('medical bed: the hint is the player\'s only when their own health goes up; its ~122 s repeat never counts (server #138)', async () => {
  const line = (t: number) => `<${new Date(Date.parse('2026-12-01T12:00:00.000Z') + t * 1000).toISOString()}> [Notice] <SHUDEvent_OnNotification> Added notification "Medical Bed: The bed has restored your health and reset your BDL. Use the Treatment tab to heal injuries (depending on the bed's tier)." [7]\n`;
  // repeats: lines at 0, +121, +302, +423, +435 s -> first showings at 0, +302, +435 (ids keep the line's time)
  const t = new Sc50LogTracker();
  const kept = [0, 121, 302, 423, 435].flatMap((s) => t.handle(line(s).trim(), '<player>').out.map((o) => o.local!.timestamp));
  assert.deepEqual(kept, [0, 302, 435].map((s) => line(s).slice(1, 25)));
  assert.equal(t.handle(line(0).trim(), '<player>').out.length, 0, 'the same line read again is no second event');

  const at = 1_000_000;
  const h = (pairs: Array<[number, number]>) => pairs.map(([dt, health]) => ({ at: at + dt * 1000, health }));
  assert.equal(healedAt(h([[-10, 100]]), at), 'no', 'already full: not this player');
  assert.equal(healedAt(h([[-5, 40], [4, 100]]), at), 'yes');
  assert.equal(healedAt(h([[-3, 40], [21, 40]]), at), 'no', 'still hurt after 20 s');
  assert.equal(healedAt(h([[-3, 40]]), at), 'wait');
  assert.equal(healedAt([], at), 'unknown');
  assert.equal(healedAt(h([[-61, 40], [4, 100]]), at), 'unknown', 'a reading more than a minute old does not count');
  assert.equal(healedAt(h([[-1, 40], [4, 100]]), at), 'unknown', 'a reading within 2 s of the line is not "before" it');

  // no reading at all (telemetry off): no event (server #138)
  assert.equal(await medicalBedIsTheirs(at, { samples: () => [] }), false);
  // hurt before, healed a little later: decided when the 20 s are up
  const samples = h([[-3, 40]]);
  let fire: (() => void) | null = null;
  let waited = 0;
  const p = medicalBedIsTheirs(at, { samples: () => samples, now: () => at, setTimer: (fn, ms) => ((fire = fn), (waited = ms)) });
  samples.push(...h([[9, 100]]));
  fire!();
  assert.deepEqual([await p, waited], [true, 23_000]);

  // in the parser: full health before the line -> nothing; no telemetry -> nothing
  await login();
  ownHealth.clear();
  ownHealth.record(Date.parse(line(0).slice(1, 25)) - 10_000, 100);
  await parse(line(0));
  ownHealth.clear();
  await parse(line(500));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(events().filter((e) => e.eventType === 'medical').length, 0);

  // the buffer: a gauge with only a max reads 0 (telemetry-service passes gaugePct), old samples go
  const b = new OwnHealth();
  b.record(0, 0);
  b.record(OwnHealth.KEEP_MS + 10, 50);
  assert.deepEqual(b.samples().map((x) => x.health), [50]);
  b.record(OwnHealth.KEEP_MS + 20, null);
  assert.equal(b.samples().length, 1);
});

// ---- Body lists (CSCActorCorpseUtils): written for other people's bodies too. Every name and id is made up. ----
const clock = (s: number) => new Date(Date.parse('2031-03-04T10:00:00.000Z') + s * 1000).toISOString();
const signIn = `<${clock(0)}> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid ${GEID} - accountId 1 - name Test_Pilot - state STATE_CURRENT [Team_GameServices][Login]`;
const wear = (s: number, id: number, cls = 'body_01_noMagicPocket', port = 'Body_ItemPort') =>
  `<${clock(s)}> [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_${id}, ${cls}, ${id}] Status[persistent] Port[${port}] Elapsed[1.000000] [Team_ActorFeatures][Inventory]`;
const bodyItem = (s: number, id: number, cls = 'body_01_noMagicPocket', port = 'Body_ItemPort') =>
  `<${clock(s)}> [Notice] <Adding non kept item [CSCActorCorpseUtils::PopulateItemPortForItemRecoveryEntitlement]> Item '${cls}_${id} - Class(${cls}) - Context(Streamable Runtime-spawned) - Socpak()', Recorded data is: Port Name '${port}', Class GUID: '00000000-0000-4000-8000-000000000001', KeptId: '1' [Team_CoreGameplayFeatures][Unknown]`;
const shipLost = (s: number) =>
  `<${clock(s)}> [Notice] <Vehicle Destroyed> Vehicle 'ANVL_Arrow_7' [7] class 'ANVL_Arrow' (owner player [${GEID}], driver [0]) destroyed: reason [Combat] level [0] -> [2] flags [4066] killer 'Other_Pilot' [9] authority [0] [Team_CGP4][Vehicle]`;
const feed = (...lines: string[]) => parse(lines.join('\n') + '\n');

test('own body list, items learned from an earlier read: one death for the whole list', async () => {
  await feed(signIn, wear(1, 9000001), wear(1, 9000002, 'test_core_01', 'Armor_Torso'));
  await feed(bodyItem(60, 9000001), bodyItem(60.001, 9000002, 'test_core_01', 'Armor_Torso'));
  assert.deepEqual(deaths, ['Test_Pilot']);
});

test('somebody else’s body list is not a death', async () => {
  await feed(signIn, wear(1, 9000001));
  await feed(bodyItem(60, 5550001), bodyItem(60.001, 5550002, 'test_core_01', 'Armor_Torso'));
  assert.deepEqual(deaths, []);
});

test('an item the player had earlier, on somebody else’s body: not their death', async () => {
  await feed(signIn, wear(1, 9000001), wear(1, 9000002, 'test_rifle_01', 'wep_stocked_2'));
  await feed(shipLost(60), bodyItem(65, 5550001), bodyItem(65.001, 9000002, 'test_rifle_01', 'wep_stocked_2'));
  assert.deepEqual(deaths, []);
});

test('somebody else’s body within 15 s of a ship loss: nothing is there to put the name on it', async () => {
  await feed(signIn, wear(1, 9000001));
  await feed(shipLost(60), bodyItem(65, 5550001));
  assert.deepEqual(deaths, []);
});

test('no kit seen yet: no death from the list alone', async () => {
  await feed(signIn, shipLost(60), bodyItem(65, 9000001));
  assert.deepEqual(deaths, []);
});

test('after a respawn the new items count too', async () => {
  await feed(signIn, wear(1, 9000001), bodyItem(60, 9000001));
  await feed(wear(95, 9000101), bodyItem(300, 9000101));
  assert.deepEqual(deaths, ['Test_Pilot', 'Test_Pilot']);
});

test('a new game session forgets the kit, also on the same game version', async () => {
  const session = (s: number) => `<${clock(s)}>    [Cmdline  ] --system-trace-env-id='pub-sc-alpha-500-1234567'`;
  await feed(session(0), signIn, wear(1, 9000001));
  await feed(session(500), signIn, bodyItem(600, 9000001));
  assert.deepEqual(deaths, []);
});

// ---- The game's placeholder instead of a mission text, and contracts after a lost connection (made-up lines) ----
const PH = '<= UNINITIALIZED =>';
const MID = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const at = (s: string) => `2026-01-01T10:${s}.000Z`;
const banner = (s: string, n: number, title: string, mid = MID) =>
  `<${at(s)}> [Notice] <SHUDEvent_OnNotification> Added notification "${title}: " [${n}] to queue. New queue size: 1, MissionId: [${mid}], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]`;
const disconnect = (s: string, rules = 'SC_Default', remote = 1) =>
  `<${at(s)}> [Notice] <Channel Disconnected> cause=30028 reason="Remote Disconnect - player inactive" isRemote=${remote} map="megamap" gamerules="${rules}" hostType="Replicant" [Team_Network]`;
const quit = (s: string) => `<${at(s)}> [Notice] <SystemQuit> CSystem::Quit invoked with - cause=30016, reason=User closed the application [Team_Unknown][System]`;
const newSession = (s: string) => `<${at(s)}> Command Line: Bin64\\StarCitizen.exe --system-trace-env-id='pub-sc-alpha-500-1234567'`;
const lost = () => events().filter(e => /contract no longer tracked/i.test(e.eventDescription));
const texts = () => events().map(e => e.eventDescription);

test('placeholder: no new, completed or withdrawn objective entry when the contract is unknown', async () => {
  await parse([banner('00:00', 1, `New Objective: ${PH}`), banner('00:01', 2, `Objective Complete: ${PH}`), banner('00:02', 3, `Objective Withdrawn: ${PH}`), banner('00:03', 4, `Contract Accepted:  ${PH}`)].join('\n'));
  assert.deepEqual(texts(), []);
});

test('placeholder: the contract name of the same MissionId stands in', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), banner('00:01', 2, `New Objective: ${PH}`), banner('00:02', 3, `Objective Complete: ${PH}`), banner('00:03', 4, `Objective Withdrawn: ${PH}`), banner('00:04', 5, `Contract Complete:  ${PH}`)].join('\n'));
  assert.deepEqual(texts(), ['Contract Accepted: Sample Run', 'New Objective: Sample Run', 'Objective Complete: Sample Run', 'Objective Withdrawn: Sample Run', 'Contract Complete: Sample Run (0m 4s)']);
  assert.ok(!JSON.stringify(events().map(({ id, ...shown }) => shown)).includes('UNINITIALIZED')); // ids are never shown
});

test('placeholder: the end of a contract is kept even without a name', async () => {
  await parse([banner('00:00', 1, `Contract Complete:  ${PH}`), banner('00:01', 2, `Contract Failed:  ${PH}`)].join('\n'));
  assert.deepEqual(texts(), ['Contract Complete', 'Contract Failed']);
});

test('placeholder: saved entries are cleaned by the same rule', () => {
  assert.equal(withoutPlaceholder({ eventType: 'objective_update', objectiveText: PH, eventDescription: `New Objective: ${PH}` }), null);
  assert.equal(withoutPlaceholder({ eventType: 'mission_accepted', missionName: PH, eventDescription: `Contract Accepted: ${PH}` }), null);
  assert.equal(withoutPlaceholder({ eventType: 'mission_complete', missionName: PH, eventDescription: `Contract Complete: ${PH}` })?.eventDescription, 'Contract Complete');
  assert.equal(withoutPlaceholder({ eventType: 'objective_update', missionName: 'Sample Run', objectiveText: PH, eventDescription: `Objective Complete: ${PH}` })?.eventDescription, 'Objective Complete: Sample Run');
});

test('lost connection to the game world: one quiet line, only when a contract was running, never failed', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), disconnect('05:00'), disconnect('05:00'), quit('05:03'), newSession('06:00')].join('\n'));
  assert.equal(lost().length, 1);
  assert.equal(lost()[0].eventType, 'session_event');
  assert.ok(!texts().some(t => /fail|abandon/i.test(t)));
});

test('no line when nothing ran: after an end, at the menu change, or on a normal quit', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), disconnect('00:30', 'SC_Frontend'), banner('01:00', 2, 'Contract Complete:  Sample Run'), disconnect('05:00')].join('\n'));
  await parse(`<${at('06:00')}> <EndMission> Ending mission for player. MissionId[${MID}] Player[someone] PlayerId[1] CompletionType[Abandon] Reason[x]`);
  await parse([banner('07:00', 3, 'Contract Accepted:  Other Run'), quit('08:00'), newSession('09:00')].join('\n'));
  assert.equal(lost().length, 0);
});

test('a 5.0 <EndMission> ends a running contract', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), `<${at('01:00')}> <EndMission> Ending mission for player. MissionId[${MID}] Player[someone] PlayerId[1] CompletionType[Complete] Reason[Mission Ended]`, disconnect('05:00')].join('\n'));
  assert.equal(lost().length, 0);
});

test('a game crash shows at the next session; a contract the game reports again runs again', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), newSession('05:00')].join('\n'));
  assert.equal(lost().length, 1);
  await parse([banner('06:00', 2, `New Objective: ${PH}`), disconnect('07:00')].join('\n'));
  assert.equal(lost().length, 2);
  assert.ok(texts().includes('New Objective: Sample Run'));
});

test('plain words, from the reader\'s side', () => {
  const w = (me: string, killers: string[], victims: string[], data: any) => shipWords(me, killers, victims, 'ORIG_m80', data);
  assert.equal(w('Me', ['Me'], ['Test_Ava'], { reason: 'SelfDestruct' }), "You destroyed Test_Ava's M80");
  assert.equal(w('Me', ['Test_Bo'], ['Me'], { reason: 'Combat' }), 'Test_Bo destroyed your M80');
  assert.equal(w('Me', ['Self-Destruct'], ['Me'], { reason: 'SelfDestruct' }), 'You blew up your own M80');
  assert.equal(w('Me', ['Environment'], ['Test_Ava'], { reason: 'Collision', aboard: [{ name: 'Me', died: true }] }), "You died when Test_Ava's M80 crashed");
  assert.equal(w('Me', ['Environment'], ['Unknown pilot'], { reason: 'Collision', aboard: [{ name: 'Me', died: false }] }), "You were aboard when somebody's M80 crashed");
  assert.equal(
    w('Me', ['Environment'], ['Me'], { reason: 'Collision', pilotDied: true, collision: { parts: ['geo_nose'], hitEntity: 'HangarDoor_SmallFront-002' } }),
    'You crashed your M80 into a hangar door (hit: nose) and died',
  );
  assert.equal(shipWords('Me', ['Unknown'], ['Test_Cy'], 'Player', { deathDetails: { fromZone: 'ORIG_m80_9000000000001', reason: 'previous zone being in a destroyed vehicle with detached interior' } }), 'Test_Cy died when the M80 they were in was destroyed');
  assert.equal(w('Me', ['Environment'], ['Test_Ava'], { reason: 'Collision', aboard: [{ name: 'Test_Bo', died: true }, { name: 'Me', died: true }] }), "You and Test_Bo died when Test_Ava's M80 crashed");
  assert.equal(w('Me', ['Unknown'], ['Me'], { reason: 'Combat' }), 'Your M80 was destroyed');
  assert.equal(w('Me', ['Unknown'], ['Me'], { reason: 'SelfDestruct', killedBy: 'named_killer' }), 'Another player destroyed your M80');
  assert.equal(w('Me', ['Self-Destruct'], ['Me'], { reason: 'SelfDestruct', deathContext: { cause: 'vehicle_destroyed' } }), 'Your M80 was destroyed');
  assert.equal(w('Me', ['Unknown'], ['Me'], { reason: 'SelfDestruct', deathContext: { cause: 'combat', unnamedPlayer: true } }), 'Another player destroyed your M80');
  assert.equal(hitWords('UNKNOWN'), '');
});

const OWNER = '200000000002';
const SHIP = '9000000000001';
const gone = (reason: string, killer: string, killerId: string, owner = OWNER) => `<2026-01-02T03:04:05.000Z> [Notice] <Vehicle Destroyed> Vehicle 'ORIG_m80_${SHIP}' [${SHIP}] class 'ORIG_m80' (owner player [${owner}], driver [0]) destroyed: reason [${reason}] level [0] -> [2] flags [4066] killer '${killer}' [${killerId}] authority [0] [Team_CGP4][Vehicle]`;
const thrown = (from = SHIP) => `<2026-01-02T03:04:05.080Z> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor '<player>' [${GEID}] ejected from zone 'ORIG_m80_${from}' [${from}] to zone 'Stanton2_Orison' [9000000000003] due to previous zone being in a destroyed vehicle with detached interior. [Team_ActorFeatures][Actor]`;
const moved = (id: string, name: string) => `<2026-01-02T03:04:15.000Z> [Notice] <CEntity::OnOwnerRemoved - unblock removal> Moving zone hosted child id = ${id} name = ${name} to unblock removal of parent id = ${SHIP} name = ORIG_m80_${SHIP} into zone host id = 9000000000003 name = Stanton2_Orison [Team_EntitySystemTech]`;
const run = (...lines: string[]) => parse(lines.join('\n') + '\n');
const last = () => events().at(-1)!;

test('your own kill that the log calls SelfDestruct is a kill', async () => {
  await login();
  await run(gone('SelfDestruct', '<player>', GEID));
  assert.equal(events().length, 1);
  assert.deepEqual([last().killers, last().deathType], [['<player>'], 'Combat']);
});

test('a ride: your death and the people moved out of the wreck belong to that ship, by its number', async () => {
  await login();
  await run(gone('Collision', 'none', '0'), thrown(), moved('200000000003', 'Test_Bo'), moved(OWNER, 'Test_Ava'), moved('9000000000009', 'Box_Crate_01_900000'));
  assert.equal(new Set(events().map((e) => e.id)).size, 1, 'one story');
  assert.deepEqual(last().victims, ['Test_Ava']);
  assert.deepEqual((last().eventData as any).aboard, [{ name: '<player>', died: true }, { name: 'Test_Bo', died: false }, { name: 'Test_Ava', died: false }]);
});

test('your death line first, the wreck line after it: still one story that knows you were in it', async () => {
  await login();
  await run(thrown(), gone('Collision', 'none', '0'));
  assert.equal(events().length, 1);
  assert.deepEqual((last().eventData as any).aboard, [{ name: '<player>', died: true }]);
});

test("another ship's wreck says nothing about you", async () => {
  await login();
  await run(gone('Collision', 'none', '0'), thrown('9000000000005'));
  assert.equal(events().length, 0);
});

test('a bump the ship survives is one small line, not a death', async () => {
  await login();
  const hit = (part: string, what: string) => `<2026-01-02T03:04:05.100Z> [Notice] <FatalCollision> Fatal Collision occured for vehicle ANVL_Hornet_F7A_${SHIP} [Part: ${part}, Pos: x: 1.0, y: 2.0, z: 3.0, Zone: Stanton2_Orison, PlayerPilot: 1] after hitting entity: ${what} [Zone: none - Class: none] [Team_CGP4]`;
  await run(hit('tail', 'Test_Ava'), '<2026-01-02T03:04:20.000Z> [Notice] <Idle> nothing');
  assert.equal(events().length, 1);
  assert.equal(last().eventType, 'ship_bump');
  assert.equal(last().eventDescription, "Your Hornet F7A's tail hit Test_Ava");
});

test('several FatalCollision lines of one crash end up in one event, with every part', async () => {
  await login();
  const hit = (ms: string, part: string, what: string) => `<2026-01-02T03:04:05.${ms}Z> [Notice] <FatalCollision> Fatal Collision occured for vehicle ORIG_m80_9000000000001 [Part: ${part}, Pos: x: 1.0, y: 2.0, z: 3.0, Zone: Stanton2_Orison, PlayerPilot: 1] after hitting entity: ${what} [Zone: none - Class: none] [Team_CGP4]`;
  const gone = `<2026-01-02T03:04:05.900Z> [Notice] <Vehicle Destroyed> Vehicle 'ORIG_m80_9000000000001' [9000000000001] class 'ORIG_m80' (owner player [${GEID}], driver [0]) destroyed: reason [Collision] level [0] -> [2] flags [2022] killer '<player>' [${GEID}] authority [0] [Team_CGP4][Vehicle]`;
  await parse([hit('100', 'Body', 'UNKNOWN'), hit('200', 'Tail', 'Hangar_Door_01_123456'), gone].join('\n') + '\n');
  assert.equal(events().length, 1);
  assert.deepEqual((events()[0].eventData as any).collision, { parts: ['Body', 'Tail'], hitEntity: 'Hangar_Door_01_123456' });
});

test('the server ended the connection: the line says so', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), disconnect('05:00')].join('\n'));
  assert.deepEqual(lost().map(e => e.eventDescription), ['Connection lost, contract no longer tracked']);
});

test('leaving on purpose or after a crash: only that the contract is no longer tracked', async () => {
  await parse([banner('00:00', 1, 'Contract Accepted:  Sample Run'), disconnect('05:00', 'SC_Default', 0)].join('\n'));
  await parse([banner('06:00', 2, 'Contract Accepted:  Other Run'), newSession('07:00')].join('\n'));
  assert.deepEqual(lost().map(e => e.eventDescription), ['Contract no longer tracked', 'Contract no longer tracked']);
});

test('reading an old log leaves what the live log said alone, also when it is stopped halfway', async () => {
  const line = (name: string) => `<2026-01-01T00:00:00.000Z> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 1 - geid 200000000009 - accountId 1 - name ${name} - state STATE_CURRENT [Team_GameServices][Login]`;
  await parse(line('Test_Ava'));
  assert.equal(getCurrentUsername(), 'Test_Ava');
  const old = oldLogReader();
  const first = old(line('Test_Bo'));
  const live = parse('a live line meanwhile');
  await Promise.all([first, live]);
  assert.equal(getCurrentUsername(), 'Test_Ava');
  // a reset that comes while the old log has its turn is meant for the live one
  const second = old(line('Test_Cy'));
  await Promise.resolve();
  resetParserState();
  await second;
  assert.equal(getCurrentUsername(), null);
});

// ---- a long read pauses so the app stays alive: what may run in a pause, and what may not ----

/** Lines that are no events, enough of them that the parser pauses many times between the real ones. */
const noise = Array.from({ length: 4000 }, (_, i) => `<2026-12-20T10:00:00.000Z> [Notice] <Streaming> Entity [OBJ_${i}] state changed, pos x: 1.0 y: 2.0 z: 3.0 [Team_GameServices][Physics]`).join('\n') + '\n';
const BUSY = ['vehicle-destroyed-n1.txt', 'vehicle-destroyed-n2.txt', 'mission-end-50.txt', 'objective-complete.txt', 'shop-buy-success-req.txt', 'shop-buy-success-resp.txt', 'hangar-50.txt', 'quantum.txt'];
/** A whole busy log: a login, then events far apart. */
const busy = () => fx('login.txt') + '\n' + BUSY.map((f) => noise + fx(f)).join('\n');
const told = () => emitted.map((e) => JSON.stringify(e.event));
async function alone(read: () => Promise<void>) {
  resetParserState();
  clearEmitted();
  await read();
  return told();
}

test('two pieces asked for at once are read one after the other, in the order asked', async () => {
  const [first, second] = [busy(), noise + fx('reward.txt') + noise + fx('emergency.txt')];
  const wanted = await alone(async () => { await parse(first); await parse(second); });
  assert.ok(wanted.length > 5);
  assert.deepEqual(await alone(async () => { await Promise.all([parse(first), parse(second)]); }), wanted);
});

test('a reset asked for in the middle of a piece waits for its end', async () => {
  const wanted = await alone(() => parse(busy()));
  const got = await alone(async () => {
    const reading = parse(busy());
    await new Promise((r) => setImmediate(r));
    await new Promise((r) => setImmediate(r));
    resetParserState();
    await reading;
  });
  assert.deepEqual(got, wanted);
  assert.ok(!getCurrentUsername() || getCurrentUsername() !== '<player>', 'and then it happens');
});

test('an old log and the live log, read at the same time, tell what each tells alone', async () => {
  const live = busy();
  const old = busy().replaceAll('<player>', 'Test_Bo').replaceAll(GEID, '200000000002');
  const liveAlone = await alone(() => parse(live));
  const oldAlone = await alone(() => oldLogReader()(old));
  const both = await alone(async () => { await Promise.all([parse(live), oldLogReader()(old), parse(noise + fx('reward.txt'))]); });
  const after = (await alone(async () => { await parse(live); await parse(noise + fx('reward.txt')); })).slice(liveAlone.length);
  assert.deepEqual(both, [...liveAlone, ...oldAlone, ...after]);
});

test('an old log keeps the open feed quiet only while it is its turn, not in its pauses', async () => {
  let quiet = false;
  const seenDuringPause: boolean[] = [];
  let going = true;
  const look = () => { if (going) { seenDuringPause.push(quiet); setImmediate(look); } };
  setImmediate(look);
  await oldLogReader((on) => (quiet = on))(busy());
  going = false;
  assert.ok(seenDuringPause.length > 2);
  assert.ok(seenDuringPause.every((q) => !q));
  assert.equal(quiet, false);
});

// ---- the cheap look before a pattern is asked (line-match.ts) ----

test('the text looked for first is one every match holds', () => {
  const read = (re: RegExp) => needlesOf(re);
  assert.deepEqual(read(/<(?<ts>[^>]+)> \[Notice\] <Shop(?:UI|ping)Provider> x+y?/), ['> [Notice] <Shop']);
  assert.deepEqual(read(/Log started on |<SystemQuit>|<Channel Disconnected>.*\bgamerules="SC/), ['Log started on ', '<SystemQuit>', '<Channel Disconnected>']);
  assert.deepEqual(read(/abcd?ef{0,3}ghij+kl/), ['ghij']);
  assert.deepEqual(read(/\d{4}-\d{2} [)(]\) done/), [') done']);
  assert.equal(read(/(one|two) \w+/i), null);
  assert.equal(read(/(one)|two/), null, 'one alternative names nothing for certain');
  assert.equal(read(/\x41bc/), null);
});

test('no line of any fixture is turned away that its pattern accepts', () => {
  const lines = fs.readdirSync(fixtureDir).filter((f) => f.endsWith('.txt')).flatMap((f) => fx(f).split('\n')).filter(Boolean);
  let matched = 0, read = 0;
  for (const [name, re] of Object.entries(PARSER_PATTERNS)) {
    if (needlesOf(re)) read++;
    for (const line of lines) {
      const plain = new RegExp(re.source, re.flags.replace(/[gy]/g, '')).test(line);
      if (!plain) continue;
      matched++;
      assert.ok(finds(line, new RegExp(re.source, re.flags.replace(/[gy]/g, ''))), `${name} turns away: ${line.slice(0, 120)}`);
    }
  }
  assert.ok(matched > 90 && read > 40, `${matched} matches, ${read} patterns with a text to look for`);
});
