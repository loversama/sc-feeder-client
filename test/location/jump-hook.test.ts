import test from 'node:test';
import assert from 'node:assert/strict';
import { LocationService } from '../../electron/modules/location/location-service';

test('the worked-out end of a jump shows on the maps only, and a reading replaces it', () => {
  let now = 1_800_000_000_000;
  const s = new LocationService({ readClipboard: () => '', enabled: () => true, gameRunning: () => true, streaming: () => true, motion: () => null, system: () => 'nyx', now: () => now });
  s.estimate({ names: ['Test'], marker: false, near: false, bodyId: 'nyx-i', spot: { lat: 10, lon: 20, height: 100, error: 20_000 } }, now);
  const on = s.onMap()!;
  assert.equal(on.position.estimate, true);
  assert.equal(on.position.error >= 20_000, true);
  assert.equal(on.position.lat, 10);
  assert.equal(s.position(), null, 'no real position: nothing for the route or the asking');
  assert.equal(s.shown(), null);
  assert.equal(s.carried, null);
  s.take(on.carry.point, (now += 1000));
  assert.equal(s.onMap()!.carry, s.carried);
  assert.equal(s.shown()!.lat, s.position()!.lat, 'no slide from the estimate');
  s.forget();
  assert.equal(s.onMap(), null);
});
