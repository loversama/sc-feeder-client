import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nameNote } from '../../shared/name-note';
import { CASES } from './contract-name-cases';
import { feedRow } from '../../shared/feed-view';
import { isSameMoment, serverEventToClient } from '../../shared/feed-events';
import { withoutPlaceholder } from '../../shared/placeholder';

test('a contract name reads plain, its note goes beside it', () => {
  for (const [raw, name, note] of CASES) assert.deepEqual(nameNote(raw), { name, note }, raw);
  assert.deepEqual(nameNote(undefined), { name: '', note: '' });
});

const raw = 'Missing: Test Hauler <EM4>[50 Rep]</EM4>';
const fromLog = { id: 'mission_accept_1', timestamp: '2026-01-01T00:00:00.000Z', killers: [], victims: [], deathType: 'Unknown', eventType: 'mission_accepted', missionName: raw, eventDescription: `Contract Accepted: ${raw}`, metadata: { source: { local: true } } } as any;

test('the feed shows no code, also for an event stored before', () => {
  const row = feedRow(fromLog)!;
  assert.equal(row.title, 'Missing: Test Hauler');
  assert.equal(row.note, '50 Rep');
});

test('the log and the server copy of one contract stay one entry, whichever side still writes the code', () => {
  const log = withoutPlaceholder(fromLog)!;
  assert.equal(log.eventDescription, 'Contract Accepted: Missing: Test Hauler');
  assert.equal(log.missionNote, '50 Rep');
  assert.deepEqual(withoutPlaceholder(log), log);
  for (const data of [{ missionName: raw }, { missionName: 'Missing: Test Hauler', missionNote: '50 Rep' }]) {
    const server = withoutPlaceholder(serverEventToClient({ id: 's1', type: 'mission_accepted', timestamp: fromLog.timestamp, data }, null)!)!;
    assert.equal(server.missionName, log.missionName);
    assert.equal(server.missionNote, '50 Rep');
    assert.ok(isSameMoment(log, server));
  }
});
