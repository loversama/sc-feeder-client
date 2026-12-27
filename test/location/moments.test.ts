import { test } from 'node:test';
import assert from 'node:assert/strict';
import { momentOf, MAX_MARK_ERROR, type MomentFacts } from '../../shared/location/moments';
import type { LivePosition } from '../../shared/location/carry';

const now = Date.parse('2026-12-27T16:00:05.000Z');
const at = '2026-12-27T16:00:00.000Z';
const position: LivePosition = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 10.12345678, lon: -20, height: 12.4, estimate: true, error: 130.4, fixAt: 0, near: null };
const facts: MomentFacts = { now, position, point: null, site: null, system: 'stanton' };
const site = { id: 'somewhere', body: { id: 'daymar', system: 'stanton' } };

test('a death and a ship left are marked with coordinates where the spot is known', () => {
  assert.deepEqual(momentOf({ type: 'player_dead', at }, facts), { kind: 'death', age: 5000, spot: { system: 'stanton', body: 'daymar', lat: 10.123457, lon: -20 }, error: 130 });
  assert.equal(momentOf({ type: 'vehicle_exited', at, vehicle: { className: 'DRAK_Cutter' } }, facts)!.ship, 'DRAK_Cutter');
  const open = momentOf({ type: 'player_dead', at }, { ...facts, position: { ...position, bodyId: null }, point: { x: 1.4, y: 2, z: 3 } })!;
  assert.deepEqual(open.spot, { system: 'stanton', space: { x: 1, y: 2, z: 3 } });
  assert.deepEqual(momentOf({ type: 'vehicle_entered', at }, facts), { kind: 'ship', age: 5000, gone: true });
});

test('a loose or missing position is never given as fact: the named place, else only the system', () => {
  const loose = { ...facts, position: { ...position, error: MAX_MARK_ERROR + 1 } };
  assert.deepEqual(momentOf({ type: 'player_dead', at }, { ...loose, site }), { kind: 'death', age: 5000, spot: { system: 'stanton', body: 'daymar', place: 'somewhere' } });
  assert.deepEqual(momentOf({ type: 'player_dead', at }, loose)!.spot, { system: 'stanton', body: 'daymar' });
  assert.deepEqual(momentOf({ type: 'player_dead', at }, { ...facts, position: null })!.spot, { system: 'stanton' });
  assert.equal(momentOf({ type: 'player_dead', at }, { ...facts, position: null, system: null }), null);
  assert.equal(momentOf({ type: 'player_downed', at }, facts), null);
});
