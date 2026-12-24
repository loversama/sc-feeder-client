/** One crash with three people, told by Game.log and by three server copies in any order: one entry, the owner's ship. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isSameMoment, plainPlace, serverEventToClient } from '../../shared/feed-events';
import { placeLabel } from '../../shared/place-label';
import { capitalised } from '../../shared/game-names';
import { parseLogContent, resetParserState } from '../../electron/modules/log-parser';
import { getGlobalKillEvents, initializeEventProcessor, processKillEvent } from '../../electron/modules/event-processor';
import { getEventDatabase } from '../../electron/modules/event-database';
import { eventStory } from '../../src/components/feed/from-event';
import { sentence, type Story } from '../../src/components/feed/story';
import { seen } from './stubs/app-modules';

process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-crash-'));
const login = () => fs.readFileSync(path.join(process.env.FEED_FIXTURES!, 'session-5.0.205.txt'), 'utf8').split('\n')[0] + '\n';
const START = Date.now() - 6 * 3_600_000;
const [ME, OWNER, MATE] = ['200000000001', '200000000002', '200000000003'];
const WHY = 'previous zone being in a destroyed vehicle with detached interior';

/** One crash, minutes after the one before it, with its own ship number. */
function crash(n: number) {
  const ship = String(9_000_000_100_000 + n);
  const at = (ms: number) => new Date(START + n * 120_000 + ms).toISOString();
  const moved = (child: string, id: string) =>
    `<${at(10_000)}> [Notice] <CEntity::OnOwnerRemoved - unblock removal> Moving zone hosted child id = ${id} name = ${child} to unblock removal of parent id = ${ship} name = ORIG_m80_${ship} into zone host id = 9000000000003 name = Stanton2_Orison [Team_EntitySystemTech]\n`;
  const log =
    `<${at(713)}> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'TestPilot' [${ME}] ejected from zone 'ORIG_m80_${ship}' [${ship}] to zone 'Stanton4_NewBabbage' [9000000000003] due to ${WHY}. [Team_ActorFeatures][Actor]\n` +
    `<${at(637)}> [Notice] <Vehicle Destroyed> Vehicle 'ORIG_m80_${ship}' [${ship}] class 'ORIG_m80' (owner player [${OWNER}], driver [0]) destroyed: reason [Collision] level [0] -> [2] flags [4066] killer 'none' [0] authority [0] [Team_CGP4][Vehicle]\n`;
  const names = moved('Marrow', MATE) + moved('Test_Owner', OWNER);
  const uuid = (k: number) => `5eed0000-0000-4000-8000-${String(n * 10 + k).padStart(12, '0')}`;
  // as the server sends them: my own keeps the game's numbers, other people's have them taken out
  const own = {
    id: uuid(1), correlationId: `death410_${ME}_${n}`, type: 'death', timestamp: at(713),
    data: { playerHandle: 'TestPilot', victims: [{ handle: 'TestPilot' }], killers: [{ handle: 'Environment' }], specificDeathType: 'Crash', shipOwner: 'Test_Owner', location: 'Stanton4 NewBabbage', deathDetails: { fromZone: `ORIG_m80_${ship}`, reason: WHY } },
  };
  const owners = {
    id: uuid(2), correlationId: `vd410_${ship}_2`, type: 'vehicle_destruction', timestamp: at(2043),
    data: { playerHandle: 'Test_Owner', victims: [{ handle: 'Test_Owner' }], killers: [{ handle: 'Environment' }], vehicle: 'ORIG_m80', vehicleClass: 'ORIG_m80', reason: 'Collision', specificDeathType: 'Collision', ownLoss: true, pilotDied: true, unpiloted: false, location: 'Stanton2 Orison' },
  };
  const mates = {
    id: uuid(3), correlationId: `death410_${MATE}_${n}`, type: 'death', timestamp: at(2068),
    data: { playerHandle: 'Marrow', victims: [{ handle: 'Marrow' }], killers: [{ handle: 'Environment' }], specificDeathType: 'Crash', shipOwner: 'Test_Owner', location: 'Nyx Gateway', deathDetails: { fromZone: 'ORIG_m80', reason: WHY } },
  };
  return { ship, at, log, names, own, owners, mates };
}
type Crash = ReturnType<typeof crash>;

const fromServer = (copy: object) => {
  const e = serverEventToClient(structuredClone(copy), 'TestPilot')!;
  e.metadata = { ...(e.metadata ?? {}), source: { server: true, local: false, external: true } };
  return processKillEvent(e, false, 0, 'server');
};
const STEPS = {
  log: (c: Crash) => parseLogContent(c.log, false),
  names: (c: Crash) => parseLogContent(c.names, false),
  own: (c: Crash) => fromServer(c.own),
  owners: (c: Crash) => fromServer(c.owners),
  mates: (c: Crash) => fromServer(c.mates),
};
type Step = keyof typeof STEPS;

const rowsOf = async (c: Crash) => {
  const t = Date.parse(c.at(0));
  return ((await getGlobalKillEvents(2000)) as any[]).filter((e) => Math.abs(Date.parse(e.timestamp) - t) < 30_000);
};
const o = { me: 'TestPilot', name: (id: string) => id.replace(/^ORIG_/, ''), isNpc: () => false };
const read = (s: Story) =>
  sentence(s).map((x) => ('you' in x ? x.you : 'person' in x ? x.person.name + (x.possessive ? '’s' : '') : 'ship' in x ? x.ship.name : 'thing' in x ? x.thing.name : x.text)).join('');

async function assertOne(c: Crash, label: string) {
  const rows = await rowsOf(c);
  assert.equal(rows.length, 1, `${label}: ${rows.map((e) => e.eventDescription).join(' | ')}`);
  const [e] = rows;
  assert.deepEqual(e.victims, ['Test_Owner'], label);
  assert.deepEqual(e.eventData.aboard.map((a: any) => `${a.name}${a.died ? ' died' : ''}`).sort(), ['Marrow died', 'TestPilot died', 'Test_Owner died'], label);
  assert.match(e.eventDescription, /^You and 2 others died when Test_Owner's (Origin )?m80 crashed/i, label);
  assert.match(e.location, /NewBabbage|New Babbage/, `${label}: my own place`);
  const story = eventStory(e, o);
  assert.match(read(story), /^You and 2 others died when Test_Owner’s (Origin )?m80 crashed/i, label);
  assert.equal(story.aboard?.length, 3, label);
}

const orders = (list: Step[]): Step[][] => (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));

test('the order it really arrives in', async () => {
  await initializeEventProcessor();
  await parseLogContent(login(), false);
  const c = crash(0);
  for (const step of ['log', 'own', 'owners', 'mates', 'names'] as Step[]) await STEPS[step](c);
  await assertOne(c, 'real order');
});

test('every other order, the server first too', async () => {
  const all = orders(['log', 'names', 'own', 'owners', 'mates']).filter((o) => o.indexOf('log') < o.indexOf('names'));
  const failed: string[] = [];
  for (const [i, order] of all.entries()) {
    const c = crash(i + 1);
    for (const step of order) await STEPS[step](c);
    await assertOne(c, order.join(' ')).catch((e) => failed.push(e.message.split('\n')[0]));
  }
  assert.deepEqual(failed.slice(0, 8), [], `${failed.length} of ${all.length} orders`);
});

test('the same when the server copy does not carry the id of my own line', async () => {
  const failed: string[] = [];
  for (const [i, order] of orders(['log', 'names', 'own', 'owners', 'mates']).filter((o) => o.indexOf('log') < o.indexOf('names')).entries()) {
    const c = crash(200 + i);
    c.owners.correlationId = `vd410_${c.ship}_3`;
    for (const step of order) await STEPS[step](c);
    await assertOne(c, order.join(' ')).catch((e) => failed.push(e.message.split('\n')[0]));
  }
  assert.deepEqual(failed.slice(0, 8), [], `${failed.length} orders`);
});

test('the three rows already saved become one after a restart, and do not come back', async () => {
  const c = crash(100);
  c.owners.correlationId = 'vd410_other_2';
  const local = {
    id: `vd410_${c.ship}_2`, timestamp: c.at(637), killers: ['Environment'], victims: ['TestPilot'], deathType: 'Collision', vehicleType: 'ORIG_m80', vehicleModel: 'ORIG_m80', playerName: 'TestPilot',
    eventDescription: 'You crashed your m80', location: 'Stanton4_NewBabbage', isPlayerInvolved: true, metadata: { source: { local: true, server: true } },
    eventData: { reason: 'Collision', vehicleId: c.ship, aboard: [{ name: 'TestPilot', died: true }, { name: 'Marrow', died: false }, { name: 'Test_Owner', died: false }] },
  };
  getEventDatabase().insertEvent(local as any, 'both');
  for (const copy of [c.mates, c.owners]) getEventDatabase().insertEvent({ ...serverEventToClient(copy, 'TestPilot')!, playerName: 'TestPilot', metadata: { source: { server: true, local: false, external: true } } } as any, 'server');
  assert.equal((await rowsOf(c)).length, 3);

  resetParserState();
  const sent = seen.renderer.length;
  await parseLogContent(login(), true);
  await parseLogContent(c.log + c.names, true);
  await assertOne(c, 'restart');
  const said = seen.renderer.slice(sent).filter((d) => d.event.id === local.id).at(-1);
  for (const id of [c.mates.id, c.owners.id]) assert.ok(said.event.metadata.mergedFrom.includes(id), 'the window is told which rows are gone');

  for (const copy of [c.mates, c.owners, c.own]) await fromServer(copy);
  await assertOne(c, 'sent again');
});

test('a later corrected copy replaces the wrong place of the same server event', async () => {
  const c = crash(101);
  await fromServer(c.owners);
  await fromServer({ ...c.owners, data: { ...c.owners.data, location: 'Nyx Levski' } });
  const rows = await rowsOf(c);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].location, 'Nyx Levski');
});

test('the city the log names, not whose law applies there; also for an entry already saved with that', async () => {
  const c = crash(102);
  const log = c.log.replaceAll('Stanton4_NewBabbage', 'levski_all-001'), names = c.names.replaceAll('Stanton4_NewBabbage', 'levski_all-001');
  const law = `<${c.at(-60_000)}> [Notice] <SHUDEvent_OnNotification> Added notification "Entered People's Alliance Jurisdiction: " [8] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]\n`;
  const place = async () => { const wrecks = (await rowsOf(c)).filter((e) => e.eventData?.reason); assert.equal(wrecks.length, 1); return placeLabel(wrecks[0].location)?.text; };
  await parseLogContent(law + log + names, false);
  assert.equal(await place(), 'Levski, Delamar');

  const saved = crash(103);
  getEventDatabase().insertEvent({
    id: `vd410_${saved.ship}_2`, timestamp: saved.at(637), killers: ['Environment'], victims: ['Test_Owner'], deathType: 'Collision', vehicleType: 'ORIG_m80', vehicleModel: 'ORIG_m80', playerName: 'TestPilot',
    eventDescription: "You died when Test_Owner's M80 crashed", location: "People'S Alliance Jurisdiction", isPlayerInvolved: true, metadata: { source: { local: true, server: true } },
    eventData: { reason: 'Collision', vehicleId: saved.ship, aboard: [{ name: 'TestPilot', died: true }] },
  } as any, 'both');
  resetParserState();
  await parseLogContent(login() + saved.log.replaceAll('Stanton4_NewBabbage', 'levski_all-001'), true);
  const [e] = await rowsOf(saved);
  assert.equal(placeLabel(e.location)?.text, 'Levski, Delamar');
});

test('place names keep their small s; parts of a city are the city, nothing else is guessed', () => {
  assert.equal(plainPlace("People'S Alliance Jurisdiction"), "People's Alliance Jurisdiction");
  assert.equal(capitalised("People's alliance"), "People's Alliance");
  assert.equal(placeLabel('levski_v2_refindeck')?.text, 'Levski, Delamar');
  assert.equal(placeLabel('levskiish_1'), undefined);
  assert.equal(placeLabel("People's Alliance Jurisdiction"), undefined);
});

test('since when the owner plays is not part of a crash', () => {
  const crashed = { ...serverEventToClient(crash(104).owners, 'TestPilot')!, victimRsiRecord: '#1', victimEnlisted: 'Oct 1 2016' } as any;
  assert.equal(eventStory(crashed, o).about, undefined);
  assert.equal(eventStory({ ...crashed, victimOrg: 'Test Org', victimOrgSid: 'TST' }, o).about?.org?.name, 'Test Org');
});

test('a dogfight: ships of one class destroyed within seconds stay apart', () => {
  const wreck = (owner: string | null, ms: number, data: Record<string, unknown> = {}) =>
    serverEventToClient({ id: `w-${owner}-${ms}`, type: 'vehicle_destruction', timestamp: new Date(START + ms).toISOString(), data: { victims: [owner ?? 'Unknown pilot'], killers: ['Test_Ace'], vehicle: 'ORIG_m80', vehicleClass: 'ORIG_m80', reason: 'Combat', ...data } }, 'TestPilot')!;
  const death = (name: string, owner: string | null, ms: number) =>
    serverEventToClient({ id: `d-${name}-${ms}`, type: 'death', timestamp: new Date(START + ms).toISOString(), data: { victims: [name], ...(owner ? { shipOwner: owner } : {}), deathDetails: { fromZone: 'ORIG_m80', reason: WHY } } }, 'TestPilot')!;
  assert.equal(isSameMoment(wreck('Quillon', 0), wreck('Brack', 2000)), false, 'two owners');
  assert.equal(isSameMoment(wreck(null, 0), wreck(null, 2000)), false, 'nothing says they are one');
  assert.equal(isSameMoment(wreck(null, 0), wreck('Brack', 2000)), false, 'I was in neither');
  assert.equal(isSameMoment(wreck('Quillon', 0), death('Marrow', 'Brack', 500)), false, 'somebody from another ship');
  assert.equal(isSameMoment(wreck('AEGS_x', 0, { isNpcTarget: true, victims: ['ORIG_m80'] }), wreck('AEGS_x', 2000, { isNpcTarget: true, victims: ['ORIG_m80'] })), false, 'two NPC ships');
  assert.equal(isSameMoment(wreck('Quillon', 0, { vehicleId: '9000000000001' }), wreck('Quillon', 900, { vehicleId: '9000000000002' })), false, 'two numbers');
  assert.equal(isSameMoment(wreck('Quillon', 0), wreck('Quillon', 6000)), false, 'too far apart');
  assert.equal(isSameMoment(death('Marrow', 'Quillon', 0), wreck('Quillon', 1000, { vehicleClass: 'AEGS_Gladius', vehicle: 'AEGS_Gladius' })), false, 'another class');
  assert.equal(isSameMoment(death('Marrow', 'Quillon', 0), wreck('Quillon', 1000)), true);
});

test('the server\'s copy of a crash keeps what the ship flew into', () => {
  const e = serverEventToClient({
    id: 'hit-1', type: 'vehicle_destruction', timestamp: new Date(START).toISOString(),
    data: { victims: ['Test_Jo'], killers: [], vehicle: 'ORIG_m80', vehicleClass: 'ORIG_m80', reason: 'Collision', collisionWith: 'HangarDoor_Large_123456' },
  }, 'Test_Jo');
  assert.equal(e?.eventData?.collisionWith, 'HangarDoor_Large_123456');
});
