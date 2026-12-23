import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { isPeoplePage, placePath, problemFromError, problemFromStatus, retryDelay, safeSitePath, sectionOfUrl, sectionPath, LEADERBOARD_IN_MENUS } from '../../shared/main-view';
import { allResultsPath, mapResults } from '../../src/main-window/useSearch';

test('sections and paths', () => {
  assert.equal(sectionPath('profile', 'Some Pilot'), '/user/Some%20Pilot');
  assert.equal(sectionPath('profile', null), '/profile');
  assert.equal(sectionPath('map', null), '/map');
  assert.equal(sectionOfUrl('https://voidlog.gg/user/x?source=electron'), 'profile');
  assert.equal(sectionOfUrl('https://voidlog.gg/event/12'), 'events');
  for (const p of ['/my-orgs', '/orgs', '/orgs/ABC?tab=members']) assert.equal(sectionOfUrl('https://voidlog.gg' + p), 'my-orgs', p);
  for (const p of ['/missions', '/mission/x', '/contracts?q=1']) assert.equal(sectionOfUrl('https://voidlog.gg' + p), 'missions', p);
  for (const p of ['/wiki', '/ships', '/ship/x', '/armour/x', '/weapons', '/blueprint/x', '/npcs', '/location/x', '/item/x', '/material/x']) assert.equal(sectionOfUrl('https://voidlog.gg' + p), 'wiki', p);
  assert.equal(sectionOfUrl('https://voidlog.gg/constructor'), null);
  assert.equal(sectionOfUrl('https://voidlog.gg/user/mapmaker'), 'profile', 'a name containing a section does not confuse it');
});
test('Wiki stands in every menu where Stats stood; the Stats page itself still opens', () => {
  const read = (p: string) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
  const tabs = [...read('src/pages/WebContentPage.vue').matchAll(/\{ key: '([a-z-]+)', label:/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['telemetry', 'profile', 'leaderboard', 'my-orgs', 'map', 'events', 'wiki', 'missions']);
  assert.equal(LEADERBOARD_IN_MENUS, false, 'out of every menu for now');
  assert.equal(sectionOfUrl('https://voidlog.gg/leaderboard'), 'leaderboard', 'the page still opens, and marks no other tab');
  assert.equal(sectionPath('my-orgs', null), '/my-orgs');
  for (const [p, hidden] of [['electron/modules/tray-manager.ts', /\.\.\.\(LEADERBOARD_IN_MENUS \? \[\{\s+label: 'Leaderboard'/], ['src/components/Navigation.vue', /v-if="LEADERBOARD_IN_MENUS"\s+@click="handleCommand\('leaderboard'\)/], ['src/components/KillFeed.vue', /v-if="LEADERBOARD_IN_MENUS"\s+@click="openLeaderboard"/]] as const) assert.match(read(p), hidden, p);
  for (const p of ['electron/modules/tray-manager.ts', 'src/components/Navigation.vue', 'src/components/KillFeed.vue'])
    assert.doesNotMatch(read(p), /['"]Stats['"]|>Stats<|\('stats'/, p);
  assert.equal(sectionOfUrl('https://voidlog.gg/stats'), 'stats', 'no other tab is marked on it');
  assert.equal(sectionPath('stats', null), '/stats');
});

test('a missing Org page gets the window\'s own message, other missing pages stay the site\'s', () => {
  assert.equal(problemFromStatus(404, 'https://voidlog.gg/my-orgs?source=electron'), 'missing');
  assert.equal(problemFromStatus(404, 'https://voidlog.gg/user/nobody'), null);
  assert.equal(problemFromStatus(404, 'https://voidlog.gg/orgs/NOPE'), null);
  assert.equal(problemFromStatus(503, 'https://voidlog.gg/my-orgs'), 'server');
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

test('search: the display name beside the handle, event times, and the way to everything', () => {
  const r = mapResults([{ type: 'user', label: 'handle_a', displayName: 'Shown Name', organizationName: 'Org' }, { type: 'user', label: 'Same', displayName: 'same' }, { type: 'event', value: 'e', label: 'Crash', timestamp: '2026-12-21T12:57:00Z' }]);
  assert.deepEqual(r.users.map((u) => u.note), ['Shown Name · Org', '']);
  assert.match(r.events[0].note, /^2[12] Dec/);
  assert.equal(allResultsPath(' a b '), '/search?q=a%20b');
});
test('the Telemetry page may open your party and an overlay layout, nothing else', () => {
  assert.ok(isPeoplePage('/party') && isPeoplePage('/orgs/TEST-1?tab=overlay'));
  for (const p of ['/party?x=1', '/orgs/TEST', '/orgs/a/b?tab=overlay', '/settings', '//evil.test', 5]) assert.equal(isPeoplePage(p), false, String(p));
});
