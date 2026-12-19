import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placePath, problemFromError, problemFromStatus, retryDelay, safeSitePath, sectionOfUrl, sectionPath } from '../../shared/main-view';
import { mapResults } from '../../src/main-window/useSearch';

test('sections and paths', () => {
  assert.equal(sectionPath('profile', 'Some Pilot'), '/user/Some%20Pilot');
  assert.equal(sectionPath('profile', null), '/profile');
  assert.equal(sectionPath('map', null), '/map');
  assert.equal(sectionOfUrl('https://voidlog.gg/user/x?source=electron'), 'profile');
  assert.equal(sectionOfUrl('https://voidlog.gg/event/12'), 'events');
  assert.equal(sectionOfUrl('https://voidlog.gg/orgs/ABC'), null);
  assert.equal(sectionOfUrl('https://voidlog.gg/user/mapmaker'), 'profile', 'a name containing a section does not confuse it');
});
test('only our own site can be opened in the view', () => {
  assert.equal(safeSitePath('/user/x?tab=1'), '/user/x?tab=1');
  for (const p of ['https://evil.test/', '//evil.test', '/\\evil.test', 'javascript:alert(1)', '', 5, null]) assert.equal(safeSitePath(p), null, String(p));
});
test('failures are told apart', () => {
  assert.equal(problemFromError(-3, true), null, 'a newer click aborts the old load');
  assert.equal(problemFromError(-102, true), 'server');
  assert.equal(problemFromError(-102, false), 'offline');
  assert.equal(problemFromError(-106, true), 'offline');
  assert.equal(problemFromError(-118, true), 'timeout');
  assert.deepEqual([200, 404, 500, 502, 522].map(problemFromStatus), [null, null, 'server', 'server', 'server']);
  assert.deepEqual([0, 1, 2, 3, 9].map(retryDelay), [10_000, 20_000, 40_000, 60_000, 60_000]);
});
test('search: real results only, odd ones skipped', () => {
  const r = mapResults([{ type: 'user', label: 'A/B', value: '1', pfpUrl: 'javascript:x' }, { type: 'organization', label: 'Org', value: 'ORG' }, { type: 'event' }, null, { type: 'event', value: 7, label: 'Crash' }]);
  assert.deepEqual(r.users, [{ title: 'A/B', note: '', image: '', path: '/user/A%2FB' }]);
  assert.equal(r.organizations[0].path, '/orgs/ORG');
  assert.equal(r.events.length, 1);
  assert.deepEqual(mapResults(undefined), { events: [], users: [], organizations: [] });
});

test('a place in the feed opens the map at that place, and nothing else', () => {
  assert.equal(placePath('new-babbage'), '/map?location=new-babbage');
  assert.equal(safeSitePath(placePath('new-babbage')), '/map?location=new-babbage');
  assert.equal(sectionOfUrl('https://voidlog.gg' + placePath('new-babbage')), 'map');
  for (const bad of [undefined, '', '../x?y', '//evil.example', { a: 1 }, 'x'.repeat(200)]) assert.equal(placePath(bad), null);
});
