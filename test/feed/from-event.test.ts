/** Feed events as stories: the fields of a wreck, a kill and a death. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bumpStory, eventStory } from '../../src/components/feed/from-event';
import { shipWords } from '../../shared/kill-words';
import { serverEventToClient } from '../../shared/feed-events';
import { sentence, toneOf, type Story } from '../../src/components/feed/story';

const o = { me: 'TestPilot', name: (id: string) => id.replace(/^(AEGS|DRAK)_/, '').replace(/_/g, ' '), isNpc: (id: string) => id.startsWith('PU_') };
const ev = (x: Record<string, unknown>): any => ({ id: 'vd410_1_2', timestamp: '2026-12-23T10:00:00Z', killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: true, ...x });
const read = (s: Story) =>
  sentence(s).map((x) => ('you' in x ? x.you : 'person' in x ? x.person.name + (x.possessive ? '’s' : '') : 'ship' in x ? x.ship.name : 'thing' in x ? x.thing.name : x.text)).join('');
const wreck = (data: Record<string, unknown>, x: Record<string, unknown> = {}) => eventStory(ev({ vehicleType: 'Gladius', vehicleModel: 'AEGS_Gladius', victims: ['TestPilot'], eventData: data, ...x }), o);

test('a wreck reads from its reason', () => {
  assert.equal(read(wreck({ reason: 'Combat' }, { killers: ['Brack'] })), 'Brack destroyed your Gladius');
  assert.equal(read(wreck({ reason: 'SelfDestruct' }, { killers: ['Self-Destruct'] })), 'You blew up your own Gladius');
  assert.equal(read(wreck({ reason: 'SelfDestruct', deathContext: { cause: 'vehicle_destroyed' } }, { killers: ['Self-Destruct'] })), 'Your Gladius was destroyed');
  assert.equal(read(wreck({ reason: 'Combat', killedBy: 'named_killer' }, { killers: ['Unknown'] })), 'Another player destroyed your Gladius');
  assert.equal(read(wreck({ reason: 'Combat' }, { killers: ['TestPilot'], victims: ['Unknown pilot'] })), 'You destroyed somebody’s Gladius');
  assert.equal(read(wreck({ reason: 'Combat', isNpcTarget: true }, { killers: ['TestPilot'], victims: ['AEGS_Gladius'] })), 'You destroyed an NPC Gladius');
});

test('a crash: parts, what was hit, and everybody aboard with their deaths', () => {
  const s = wreck(
    { reason: 'Collision', pilotDied: true, collision: { parts: ['geo_Wing_Left'], hitEntity: 'Hangar_Door_01' }, aboard: [{ name: 'Marrow', died: true }, { name: 'Quillon', died: false }] },
    { killers: ['Environment'] },
  );
  assert.equal(read(s), 'You crashed your Gladius into a hangar door');
  assert.equal(s.part, 'wing left');
  assert.deepEqual(s.aboard?.map((p) => [p.you ? 'you' : p.name, p.died]), [['Marrow', true], ['Quillon', false], ['you', true]]);
  assert.equal(toneOf(s), 'loss');
});

test('a kill and a death', () => {
  const kill = eventStory(ev({ killers: ['Raven'], victims: ['TestPilot'], deathType: 'Combat', weapon: 'rifle_01', location: 'Levski', gameMode: 'PU' }), o);
  assert.equal(read(kill), 'Raven killed you');
  assert.equal(kill.weapon?.id, 'rifle_01');
  assert.equal(kill.cause, 'In combat');
  const died = eventStory(ev({ killers: ['Environment'], victims: ['Test_Moss'], deathType: 'Crash' }), o);
  assert.equal(read(died), 'Test_Moss died', 'a handle keeps its underscore');
  assert.equal(died.whom?.id, 'Test_Moss');
});

test('a survived bump', () => {
  const s = bumpStory(ev({ id: 'bump_AEGS_Gladius_123456789_1', eventType: 'ship_bump', eventData: { parts: ['Nose'] } }), o);
  assert.equal(read(s), 'Your Gladius’s nose hit something');
});

test('nothing is ever said as unknown', () => {
  assert.doesNotMatch(read(wreck({ reason: 'Combat' }, { killers: ['Unknown'], victims: ['Unknown pilot'], vehicleType: undefined, vehicleModel: undefined })), /unknown|undefined/i);
});

test('handles as written; an item and a numbered NPC id still read as words', () => {
  const kill = eventStory(ev({ killers: ['A_Raven_7'], victims: ['TestPilot'], deathType: 'Combat', weapon: 'behr_rifle' }), o);
  assert.equal(read(kill), 'A_Raven_7 killed you');
  assert.equal(kill.weapon?.name, 'behr rifle');
  assert.equal(eventStory(ev({ victims: ['Human_Guard_123456789'], deathType: 'Crash' }), o).whom?.name, 'Human Guard 123456789');
});

test('a ship read from its class starts with a capital', () => {
  assert.equal(read(wreck({ reason: 'Combat' }, { killers: ['Brack'], vehicleType: 'orig_m80', vehicleModel: 'ORIG_m80' })), 'Brack destroyed your Orig m80');
  const bare = eventStory(ev({ victims: ['TestPilot'], vehicleType: 'm80', vehicleModel: 'ORIG_m80', eventData: { reason: 'Collision' } }), o);
  assert.equal(bare.ship?.name, 'M80');
});

test('a bump names the ship although the event store wrote Player', () => {
  const s = bumpStory(ev({ id: 'bump_ANVL_Hornet_F7A_9000000000007_1798070000000', eventType: 'ship_bump', vehicleModel: 'Player', eventData: { parts: ['Wing'] } }), o);
  assert.match(read(s), /^Your (F7A |Hornet)[^’]*’s wing hit something$/);
  assert.doesNotMatch(read(s), /Player/);
});

test('a bump id without the trailing time still names the ship; without any class it is your ship', () => {
  const bump = (id: string) => bumpStory(ev({ id, eventType: 'ship_bump', vehicleModel: 'Unknown', eventData: { parts: ['Wing'] } }), o);
  assert.match(read(bump('bump_ANVL_Hornet_F7A_9000000000007')), /^Your Hornet F7A’s wing hit something$/);
  assert.equal(read(bump('bump_1')), 'Your ship’s wing hit something');
});

test('a player name is never rewritten', () => {
  const spaced = { ...o, name: (id: string) => id.replace(/_\d+$/, '').replace(/_/g, ' ') };
  for (const name of ['Test_Ava', 'Name_123']) {
    assert.equal(eventStory(ev({ victims: [name], deathType: 'Crash' }), spaced).whom?.name, name);
  }
  assert.equal(eventStory(ev({ victims: ['AIModule_Guard_12'], deathType: 'Crash' }), spaced).whom?.name, 'AIModule Guard');
});

test('a ship name that starts with a number stays', () => {
  const s = eventStory(ev({ victims: ['TestPilot'], vehicleType: '100i', vehicleModel: 'ORIG_100i', eventData: { reason: 'Collision' } }), o);
  assert.equal(s.ship?.name, '100i');
});

test('an owner the server found by their number is named, but not put aboard', () => {
  const found = { reason: 'SelfDestruct', killedBy: 'named_killer', shipOwner: 'Test_Found', pilotDied: true };
  const s = wreck(found, { killers: ['TestPilot'], victims: ['Unknown pilot'] });
  assert.equal(read(s), 'You destroyed Test_Found’s Gladius');
  assert.equal(s.aboard, undefined);
  assert.equal(read(wreck(found, { killers: ['TestPilot'], victims: ['Marrow'] })), 'You destroyed Marrow’s Gladius');
  assert.equal(read(wreck({ ...found, isNpcTarget: true }, { killers: ['TestPilot'], victims: ['AEGS_Gladius'] })), 'You destroyed an NPC Gladius');
  assert.equal(shipWords('TestPilot', ['TestPilot'], ['Unknown pilot'], 'Gladius', found), "You destroyed Test_Found's Gladius");
});

test('a crash says the owner crashed it only when they are known to have flown', () => {
  const data = { reason: 'Collision', aboard: [{ name: 'TestPilot', died: true }, { name: 'Test_Owner', died: true }] };
  const x = { victims: ['Test_Owner'] };
  assert.equal(read(wreck(data, x)), 'You and Test_Owner died when Test_Owner’s Gladius crashed');
  for (const proof of [{ ownerFlew: true }, { driverName: 'Test_Owner' }]) {
    assert.equal(read(wreck({ ...data, ...proof }, x)), 'You and Test_Owner died when Test_Owner crashed their Gladius');
    assert.equal(shipWords('TestPilot', [], x.victims, 'Gladius', { ...data, ...proof }), 'You and Test_Owner died when Test_Owner crashed their Gladius');
  }
  const server = serverEventToClient({ id: 'x', type: 'vehicle_destruction', data: { victims: ['Test_Owner'], reason: 'Collision', ownerGeid: '7', driverGeid: '0', unpiloted: false } }, 'TestPilot')!;
  assert.equal(server.eventData?.ownerFlew, undefined);
  assert.equal(shipWords('TestPilot', ['Raven'], x.victims, 'Gladius', { ...data, reason: 'Combat' }), "You and Test_Owner died when Test_Owner's Gladius was destroyed by Raven");
  assert.equal(shipWords('TestPilot', [], x.victims, 'Gladius', { reason: 'Collision', aboard: [{ name: 'TestPilot', died: false }] }), "You were aboard when Test_Owner's Gladius crashed");
});

test('a computer-flown ship is an NPC’s, with its maker, however its class is written and whether or not the event says so', () => {
  const said = (vehicle: string, data: Record<string, unknown> = {}, x: Record<string, unknown> = {}) =>
    wreck({ reason: 'Combat', ...data }, { vehicleType: vehicle, vehicleModel: vehicle, victims: ['Unknown pilot'], killers: ['TestPilot'], ...x });
  for (const vehicle of ['DRAK_Cutter_PU_AI_CRIM_6001234567890', 'DRAK Cutter PU AI CRIM 6001234567890', 'DRAK_Cutter_PU_AI_CRIM'])
    assert.equal(read(said(vehicle)), 'You destroyed an NPC Drake Cutter', vehicle);
  assert.equal(read(said('DRAK_Cutter_PU_AI_CRIM_6001234567890', { isNpcTarget: true }, { vehicleType: 'NPC', victims: ['DRAK_Cutter_PU_AI_CRIM_6001234567890'] })), 'You destroyed an NPC Drake Cutter');
  assert.equal(said('ORIG_m80_PU_AI_CIV').ship?.name, 'Origin M80');
  // the server's copy of it, and the plain sentence for the notification
  const copy = serverEventToClient({ id: 'ai-1', type: 'vehicle_destruction', timestamp: '2026-12-23T10:00:00Z', data: { victims: ['DRAK_Cutter_PU_AI_CRIM'], killers: ['TestPilot'], vehicle: 'DRAK_Cutter_PU_AI_CRIM', reason: 'Combat' } }, 'TestPilot')!;
  assert.equal(read(eventStory(copy, o)), 'You destroyed an NPC Drake Cutter');
  assert.equal(shipWords('TestPilot', ['TestPilot'], ['Unknown pilot'], 'DRAK Cutter PU AI CRIM 6001234567890', { reason: 'Combat' }), 'You destroyed an NPC Drake Cutter');
});

test('the server’s copy of a crash into a door says so', () => {
  const copy = serverEventToClient({ id: 'hit-2', type: 'vehicle_destruction', timestamp: '2026-12-23T10:00:00Z', data: { victims: ['TestPilot'], killers: [], vehicle: 'AEGS_Gladius', reason: 'Collision', collisionWith: 'HangarDoor_Large_123456' } }, 'TestPilot')!;
  assert.equal(read(eventStory(copy, o)), 'You crashed your Gladius into a hangar door');
});
