import { test } from 'node:test';
import assert from 'node:assert/strict';
import { momentOf, MAX_MARK_ERROR } from '../../shared/location/moments';
import type { LivePosition } from '../../shared/location/carry';

const at = '2026-12-27T16:00:00.000Z';
const position: LivePosition = { system: 'stanton', bodyId: 'daymar', bodyName: 'Daymar', lat: 10.12345678, lon: -20, height: 12.4, estimate: true, error: 130.4, fixAt: 0, near: null };

test('death and leaving the ship are noted where the spot is known', () => {
  assert.deepEqual(momentOf({ type: 'player_dead', at }, position, null), { kind: 'death', at, system: 'stanton', body: 'daymar', lat: 10.123457, lon: -20, alt: 12, error: 130 });
  assert.equal(momentOf({ type: 'vehicle_exited', at, vehicle: { className: 'DRAK_Cutter' } }, position, null)!.ship, 'DRAK_Cutter');
  const open = momentOf({ type: 'player_dead', at }, { ...position, bodyId: null }, { x: 1.4, y: 2, z: 3 })!;
  assert.deepEqual([open.space, open.body], [{ x: 1, y: 2, z: 3 }, undefined]);
});

test('no pin without a really known spot, and none for anything else', () => {
  assert.equal(momentOf({ type: 'player_dead', at }, null, null), null);
  assert.equal(momentOf({ type: 'player_dead', at }, { ...position, error: MAX_MARK_ERROR + 1 }, null), null);
  assert.equal(momentOf({ type: 'player_dead', at }, { ...position, system: '' }, null), null);
  assert.equal(momentOf({ type: 'player_downed', at }, position, null), null);
});
