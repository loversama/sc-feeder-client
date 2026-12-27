import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapPathOrDefault, pathForMain } from '../../shared/map-window';

test('map window: only map addresses, everything else is the plain map', () => {
  assert.equal(mapPathOrDefault('/map'), '/map');
  assert.equal(mapPathOrDefault('/map?location=Stanton4'), '/map?location=Stanton4');
  for (const bad of ['/user/x', '/mapx', '//evil.example/map', 'https://evil.example/map', '/map\\..', null, undefined, 7, '']) assert.equal(mapPathOrDefault(bad), '/map', String(bad));
});

test('map pop-out links: only our own other pages go to the main window, never the map or a sign-in', () => {
  assert.equal(pathForMain('/user/x?tab=live'), '/user/x?tab=live');
  assert.equal(pathForMain('/events'), '/events');
  for (const bad of ['/map', '/map?in=hurston', '/login?redirect=/map', '/register', '/login-discord', '//evil.example/x', 'https://evil.example/x', '/a\\..', null, 7, '']) assert.equal(pathForMain(bad), null, String(bad));
});
