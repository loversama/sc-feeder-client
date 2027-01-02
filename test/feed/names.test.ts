/** No internal game names in the texts people read. All data here is made up. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shownPlace, withoutMakerCodes } from '../../shared/game-names';
import { feedRow } from '../../shared/feed-view';
import { plainPlace } from '../../shared/feed-events';
import { placeLabel, shopLabel } from '../../shared/place-label';
import { eventText, eventView } from '../../shared/telemetry/live-model';

const view = (type: string, summary: string) => eventView({ id: '1', userId: 'u', username: 'x', type, at: '2026-12-19T10:00:00.000Z', severity: 'info', summary } as any).text;
const jump = (to: string, phase = 'selected') => feedRow({ id: 'q', timestamp: '2026-12-19T10:00:00.000Z', killers: [], victims: [], eventType: 'quantum_travel', eventData: { to, phase }, metadata: { source: { local: true } } } as any)!;

test('ship events drop the maker code and keep written maker names', () => {
  assert.equal(view('vehicle_entered', 'Entered GAMA Syulen'), 'Entered Syulen');
  assert.equal(view('player_dead', 'Died in AEGS_Gladius_200000000001'), 'Died in Gladius');
  assert.equal(view('vehicle_exited', 'Left RSI Galaxy'), 'Left RSI Galaxy');
  assert.equal(withoutMakerCodes('RSI Disc. Month: Courier Run'), 'RSI Disc. Month: Courier Run');
});

test("a Game.log line keeps the underscores of people's names", () => {
  assert.equal(view('log_party_join', 'Test_Ava: Joined the party'), 'Test_Ava: Joined the party');
  // the overlay shows the same line through the same function
  assert.equal(eventText({ type: 'log_party_join', summary: 'Test_Ava_Bo: Joined the party' }), 'Test_Ava_Bo: Joined the party');
  assert.equal(eventText({ type: 'vehicle_entered', summary: 'Entered GAMA Syulen' }), 'Entered Syulen');
});

test('a quantum target id is named by its kind, or left out', () => {
  assert.equal(jump('PartyMemberMarker_123456789').title, 'Course set for a party member');
  assert.equal(jump('MISSION_QT_Quantum_Beacon_LongRange_123456789', 'arrived').title, 'Arrived at a mission marker');
  for (const id of ['UnattendedVehicleMarker_123456789', 'NavPoint_Dynamic_123456789', 'LOC_RR_XX_L1', 'AsteroidClusterBase_Pyro_Dungeon_Test']) {
    assert.equal(shownPlace(id), undefined, id);
    assert.equal(jump(id).title, 'Quantum course set', id);
    assert.equal(jump(id, 'arrived').title, 'Quantum travel complete', id);
    assert.equal(plainPlace(id), undefined, id);
  }
  // some asteroid stations are called by their code, in the game too: that is their name
  assert.equal(jump('PYAM-EXHANG-0-1').title, 'Course set for PYAM-EXHANG-0-1, Pyro');
});

test('expo booths read as makers, not codes', () => {
  assert.equal(shopLabel('SCShop_CRUS_TMBL_IAE').text, 'Crusader and Tumbril stand, Intergalactic Aerospace Expo');
});

test('food and water read like the panels', () => {
  const line = (type: string, summary: string) => eventView({ id: '1', userId: 'u', username: 'x', type, at: '2026-12-19T10:00:00.000Z', severity: 'info', summary } as any);
  assert.deepEqual([line('low_thirst', 'Thirsty (12%)').tag, line('low_thirst', 'Thirsty (12%)').text], ['Water', 'Water low (12%)']);
  assert.deepEqual([line('low_hunger', 'Hungry (31%)').tag, line('low_hunger', 'Hungry (31%)').text], ['Food', 'Food low (31%)']);
});

test('the new lines name no place, so the server still passes them on', () => {
  for (const words of ['Food', 'Water', 'Food low', 'Water low']) assert.equal(placeLabel(words), undefined, words);
});
