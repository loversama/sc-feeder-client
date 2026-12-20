import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPathOrDefault } from '../../shared/map-window';

test('map window: only map addresses, everything else is the plain map', () => {
  assert.equal(mapPathOrDefault('/map'), '/map');
  assert.equal(mapPathOrDefault('/map?location=Stanton4'), '/map?location=Stanton4');
  for (const bad of ['/user/x', '/mapx', '//evil.example/map', 'https://evil.example/map', '/map\\..', null, undefined, 7, '']) assert.equal(mapPathOrDefault(bad), '/map', String(bad));
});
