import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventAsks, eventDetails } from '../../shared/event-details';
import type { KillEvent } from '../../shared/types';

const event = (more: Partial<KillEvent>): KillEvent => ({ id: '1', timestamp: '2026-12-22T10:00:00Z', killers: [], victims: [], deathType: 'Unknown', eventDescription: '', isPlayerInvolved: false, ...more });
const opts = { me: 'TestPilot', name: (id: string) => (id.startsWith('AEGS_Sabre') ? 'Sabre' : id), isNpc: (id: string) => id === 'PU_Pirate_1' };
const facts = (d: ReturnType<typeof eventDetails>) => Object.fromEntries(d.sections.flatMap((s) => s.facts).map((f) => [f.label, f.value]));

test('details of a kill: both people with what is known, and no rows for what is not', () => {
  const d = eventDetails(event({ eventType: 'kill', killers: ['Made_Up_Ace'], victims: ['TestPilot'], deathType: 'Combat', weapon: 'unknown', location: 'Stanton4_NewBabbage', gameMode: 'PU', isPlayerInvolved: true, attackerOrg: 'Made Up Org', attackerEnlisted: '-' }), opts);
  assert.equal(d.title, 'Made_Up_Ace killed TestPilot');
  assert.equal(d.label, 'Combat Death');
  assert.deepEqual(d.people.map((p) => [p.role, p.name, p.you, p.org, p.enlisted]), [['Attacker', 'Made_Up_Ace', false, 'Made Up Org', undefined], ['Killed', 'TestPilot', true, undefined, undefined]]);
  assert.equal(d.place?.text, 'New Babbage, microTech');
  assert.deepEqual(facts(d), {});
});

test('details of a death without a known killer: nobody is made up', () => {
  const d = eventDetails(event({ eventType: 'death', killers: ['Unknown'], victims: ['TestPilot'] }), opts);
  assert.equal(d.title, 'TestPilot died');
  assert.equal(d.label, 'Death');
  assert.deepEqual(d.people.map((p) => p.role), ['Died']);
  const aboard = eventDetails(event({ eventType: 'death', killers: ['Unknown'], victims: ['TestPilot'], vehicleType: 'AEGS_Sabre_1001' }), opts);
  assert.deepEqual(aboard.people.map((p) => p.role), ['Pilot']);
  assert.deepEqual(d.sections, []);
});

test('details of a lost ship: the ship and its cause, an NPC marked', () => {
  const d = eventDetails(event({ eventType: 'vehicle_destruction', killers: ['PU_Pirate_1'], victims: ['TestPilot'], deathType: 'Hard', vehicleType: 'AEGS_Sabre_1001', weapon: 'Combat', damageType: 'Combat' }), opts);
  assert.equal(d.title, "TestPilot's Sabre was destroyed");
  assert.deepEqual(d.people.map((p) => [p.role, p.npc, !!p.profile]), [['Caused by', true, false], ['Owner', false, true]]);
  assert.deepEqual(facts(d), { Ship: 'Sabre', Cause: 'Combat' });
});

test('details of a destruction line from the log, which has no eventType', () => {
  const d = eventDetails(event({ killers: ['Made_Up_Ace'], victims: ['TestPilot'], deathType: 'Combat', vehicleType: 'AEGS_Sabre_1001' }), opts);
  assert.equal(d.title, "TestPilot's Sabre was destroyed");
  assert.deepEqual(d.people.map((p) => p.role), ['Caused by', 'Owner']);
});

test('details of a contract and of a quantum trip', () => {
  const mission = eventDetails(event({ eventType: 'mission_complete', missionName: 'Made Up Contract', missionDuration: 754, missionOrganization: 'Navy.Baramsco', eventData: {} }), opts);
  assert.equal(mission.title, 'Made Up Contract');
  assert.deepEqual(mission.people, []);
  assert.deepEqual(facts(mission), { Status: 'Complete', 'Given by': 'Navy Baramsco', Took: '12m 34s' });
  const trip = eventDetails(event({ eventType: 'quantum_travel', destination: 'Stanton4_NewBabbage', eventData: { phase: 'arrived', from: 'Stanton2_Orison', durationSec: 95 } }), opts);
  assert.equal(trip.label, 'Quantum travel');
  assert.equal(trip.title, 'Arrived at New Babbage, microTech');
  assert.deepEqual(facts(trip), { From: 'Orison, Crusader', To: 'New Babbage, microTech', 'Trip time': '1m 35s' });
  assert.ok(trip.sections[0].facts.every((f) => f.label === 'Trip time' || f.places?.length));
});

test('names with a page are links, the rest stay words', () => {
  const lost = event({ eventType: 'vehicle_destruction', killers: ['PU_Pirate_1'], victims: ['TestPilot'], vehicleType: 'AEGS_Sabre_1001', weapon: 'KLWE_Cannon' });
  assert.deepEqual(eventAsks(lost, opts).map((a) => `${a.kind}:${a.id}`), ['ship:AEGS_Sabre_1001', 'item:KLWE_Cannon', 'npc:PU_Pirate_1']);
  const d = eventDetails(lost, { ...opts, page: (kind) => (kind === 'ship' ? '/ship/AEGS_Sabre' : kind === 'npc' ? '/npc/pirate' : undefined) });
  assert.deepEqual(d.sections.flatMap((s) => s.facts).map((f) => [f.label, f.to]), [['Ship', '/ship/AEGS_Sabre'], ['Cause', undefined]]);
  assert.equal(d.people[0].page, '/npc/pirate');
  assert.equal(d.people[1].page, undefined);
});

test('a contract links its mission, a blueprint reward has its own section', () => {
  // the website has all of them
  const found = { ...opts, page: (kind: string, id: string) => `/${kind}/${id}` };
  // without an answer a mission is words only
  assert.equal(eventDetails(event({ eventType: 'mission_complete', missionName: 'Made Up Run', contractDefinitionId: 'abc-123' }), opts).sections[0].facts.find((f) => f.label === 'Mission'), undefined);
  const done = eventDetails(event({ eventType: 'mission_complete', missionName: 'Made Up Run', contractDefinitionId: 'abc-123' }), found);
  assert.equal(done.sections[0].facts.find((f) => f.label === 'Mission')?.to, '/mission/abc-123');
  const won = eventDetails(event({ eventType: 'reward_earned', eventData: { kind: 'blueprint', reward: 'Made Up Rifle', blueprintKey: 'bp.rifle', likelyFrom: { inferred: true, title: 'Made Up Run', id: 'abc-123' } } }), found);
  assert.equal(won.sections[0].title, 'Reward');
  assert.deepEqual(won.sections[0].facts.map((f) => [f.label, f.to]), [['Blueprint', '/blueprint/bp.rifle'], ['Likely from', '/mission/abc-123']]);
  const guess = eventDetails(event({ eventType: 'reward_earned', eventData: { kind: 'blueprint', reward: 'Made Up Rifle', likelyFrom: { title: 'Not inferred' } } }), opts);
  assert.deepEqual(guess.sections[0].facts.map((f) => [f.label, f.to]), [['Blueprint', undefined]]);
});

test('the sentence keeps everything but the maker code, and goes only when it is the title', () => {
  const crash = (eventDescription: string, more = {}) => eventDetails(event({ eventType: 'vehicle_destruction', deathType: 'Collision', victims: ['TestPilot'], vehicleType: 'AEGS_Sabre_1001', eventDescription, ...more }), opts);
  const lead = crash('A collision occurred involving TestPilot (AEGS Sabre)').lead!;
  assert.match(lead, /^A collision occurred involving TestPilot \(/);
  assert.doesNotMatch(lead, /AEGS/);
  // the app's own events carry the short name as type and the internal one as model
  assert.equal(crash('A collision occurred involving TestPilot (AEGS Sabre)', { vehicleType: 'Sabre', vehicleModel: 'AEGS_Sabre' }).lead, 'A collision occurred involving TestPilot (Sabre)');
  assert.equal(crash(crash('x').title).lead, undefined);
});
