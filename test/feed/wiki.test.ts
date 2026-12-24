import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createWikiIndex } from '../../electron/modules/wiki-index';
import { logMoment, withBalanceCauses } from '../../electron/modules/telemetry/log-moments';
import { feedRow } from '../../shared/feed-view';
import { isEventPage, isWikiPage, withoutAppParams } from '../../shared/main-view';
import { playerAsk } from '../../shared/wiki-names';
import { eventView } from '../../shared/telemetry/live-model';
import type { KillEvent } from '../../shared/types';

const event = (o: Record<string, unknown>) => ({ id: 'e1', timestamp: '2026-01-01T00:00:00.000Z', killers: [], victims: [], deathType: 'Unknown', eventDescription: '', ...o }) as unknown as KillEvent;

test('every kind of name finds its page by its exact id, and nothing else is a link', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'vl-names-'));
  const asked: string[] = [];
  const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const fake = (async (url: string) => {
    asked.push(url.replace('https://example.invalid', ''));
    if (url.endsWith('/wiki-index')) return answer({ armour: ['TEST_Helmet'], weapons: { test_rifle: 'TEST_Rifle' }, ships: { test_ship: 'TEST_Ship' }, npcs: { 'test pirate': 'test-pirate' }, places: { 'test-town': 'rec-1' }, items: ['TEST_Scope'], blueprints: { 'test helmet': 'bp.test' } });
    if (url.includes('/api/leaderboard/orgs')) return answer({ data: [{ orgTag: 'TESTORG' }], total: 1 });
    if (url.endsWith('/api/contracts/11111111-2222-3333-4444-555555555555')) return answer({ contractId: '11111111-2222-3333-4444-555555555555' });
    return answer({}, 404);
  }) as typeof fetch;
  const index = createWikiIndex({ base: 'https://example.invalid', file: path.join(dir, 'w.json'), warn: () => {}, fetch: fake, knownPlayer: (h) => h === 'Test_Pilot' });
  const asks = [
    { kind: 'ship', id: 'TEST_Ship_1234567' }, { kind: 'item', id: 'test_rifle' }, { kind: 'item', id: 'TEST_Helmet' }, { kind: 'npc', id: 'Test Pirate' },
    { kind: 'place', id: 'test-town' }, { kind: 'org', id: 'testorg' }, { kind: 'mission', id: '11111111-2222-3333-4444-555555555555' }, { kind: 'mission', id: '99999999-2222-3333-4444-555555555555' }, { kind: 'mission', id: 'Test_Private' }, { kind: 'player', id: 'Test_Pilot' }, { kind: 'player', id: 'Test_Nobody' }, { kind: 'player', id: 'Test_Seen', proven: true },
    { kind: 'blueprint', id: 'bp.test' }, { kind: 'item', id: 'TEST_Scope' }, { kind: 'blueprintName', id: 'Test  Helmet' }, { kind: 'blueprintName', id: 'Other Helmet' },
    // no page: unknown names, a moon without a record, an org outside the directory, ids that are no ids
    { kind: 'item', id: 'TEST_Drink' }, { kind: 'place', id: 'nowhere' }, { kind: 'org', id: 'OTHER' }, { kind: 'mission', id: '../x' }, { kind: 'player', id: 'a/../b' }, { kind: 'player', id: 'PU_Human_Enemy_1234567' }, { kind: 'blueprint', id: 'x y' },
  ];
  assert.deepEqual(await index.pages(asks), {
    'ship:TEST_Ship_1234567': '/ship/TEST_Ship', 'item:test_rifle': '/weapon/TEST_Rifle', 'item:TEST_Helmet': '/armour/TEST_Helmet', 'npc:Test Pirate': '/npc/test-pirate',
    'place:test-town': '/location/rec-1', 'org:testorg': '/orgs/TESTORG', 'mission:11111111-2222-3333-4444-555555555555': '/mission/11111111-2222-3333-4444-555555555555', 'player:Test_Pilot': '/user/Test_Pilot', 'player:Test_Seen': '/user/Test_Seen', 'blueprint:bp.test': '/blueprint/bp.test', 'item:TEST_Scope': '/item/TEST_Scope', 'blueprintName:Test  Helmet': '/blueprint/bp.test',
  });
  assert.ok(!asked.some((u) => /Test_(Pilot|Nobody|Seen|Private)|search|users/i.test(u)), 'no name is ever sent');
  const before = asked.length;
  await index.pages(asks);
  assert.equal(asked.length, before, 'asked once: the answers are kept');
});

test('only pages of the kinds we link may be opened', () => {
  for (const ok of ['/user/TestPilot', '/orgs/TESTORG', '/location/rec-1', '/mission/11111111-2222-3333-4444-555555555555', '/weapon/TEST_Rifle']) assert.ok(isWikiPage(ok), ok);
  for (const no of ['/settings', '/user/a/b', '/user/..', 'https://example.com/user/x', '//example.com', '/user/x?auth=true', null]) assert.ok(!isWikiPage(no), String(no));
});

test('the browser gets the page without what the app adds', () => {
  assert.equal(withoutAppParams('https://voidlog.gg/ship/TEST_Ship?source=electron&embedded=true&auth=true&tab=x'), 'https://voidlog.gg/ship/TEST_Ship?tab=x');
});

test('a name on a kill is a player ask unless it is an NPC, proven only with their RSI profile', () => {
  const mine = event({ killers: ['TestPilot'], victims: ['Somebody'] });
  assert.deepEqual(playerAsk(mine, 'TestPilot', false), { kind: 'player', id: 'TestPilot' });
  assert.deepEqual(playerAsk(event({ ...mine, attackerEnlisted: 'Jan 1, 2950' }), 'TestPilot', false), { kind: 'player', id: 'TestPilot', proven: true });
  assert.deepEqual(playerAsk(event({ ...mine, victimEnlisted: '-' }), 'Somebody', false), { kind: 'player', id: 'Somebody' });
  const served = event({ killers: ['TestPilot'], victims: ['Somebody', 'Third'], visibility: 'public', metadata: { source: { local: false } } });
  assert.deepEqual(playerAsk(served, 'TestPilot', false), { kind: 'player', id: 'TestPilot', proven: true });
  assert.deepEqual(playerAsk(served, 'Third', false), { kind: 'player', id: 'Third' });
  assert.equal(playerAsk(mine, 'TestPilot', true), undefined, 'an NPC');
});

test('feed rows and timeline lines say which of their words have a page', () => {
  const bought = event({ eventType: 'shop_transaction', eventData: { item: 'TEST_Rifle', itemName: 'Test Rifle', quantity: 1, price: 10 } });
  assert.deepEqual(feedRow(bought)!.names, [{ text: 'Test Rifle', kind: 'item', id: 'TEST_Rifle' }]);
  const done = event({ eventType: 'mission_complete', missionName: 'Made Up Run', contractDefinitionId: '11111111-2222-3333-4444-555555555555', metadata: { source: { local: true } } });
  assert.deepEqual(feedRow(done)!.names, [{ text: 'Made Up Run', kind: 'mission', id: '11111111-2222-3333-4444-555555555555' }]);
  const line = eventView({ ...logMoment(done)!, userId: 'u1' });
  assert.deepEqual(line.names, [{ text: 'Made Up Run', kind: 'mission', id: '11111111-2222-3333-4444-555555555555' }]);
  assert.ok(line.text.includes('Made Up Run'));
  const boarded = eventView({ id: '2', type: 'vehicle_entered', at: '2026-01-01T00:00:00.000Z', summary: 'Entered Test Ship', userId: 'u1', vehicle: { name: 'Test Ship', className: 'TEST_Ship' } });
  assert.deepEqual(boarded.names, [{ text: 'Test Ship', kind: 'ship', id: 'TEST_Ship' }]);
  assert.equal(feedRow(event({ eventType: 'medical' }))!.names, undefined);
});

test('the timeline moments that carry names stay on this PC: only the page\u2019s own feed reads them', async () => {
  const root = path.resolve(import.meta.dirname, '../../../electron');
  const files = (await fs.readdir(root, { recursive: true })).filter((f) => f.endsWith('.ts'));
  const users: string[] = [];
  for (const f of files) if (/from '\.[./\w-]*\/log-moments'/.test(await fs.readFile(path.join(root, f), 'utf8'))) users.push(f.replace(/\\/g, '/'));
  assert.deepEqual(users.sort(), ['modules/telemetry/page-feed.ts', 'modules/telemetry/page-ipc.ts']);
  // what telemetry itself records and shares is not touched by them
  const own = { id: 'b', type: 'balance_changed', at: '2026-01-01T00:00:01.000Z', summary: 'aUEC +10', severity: 'info' as const };
  const moment = logMoment(event({ eventType: 'mission_complete', missionName: 'Made Up Run', contractDefinitionId: '11111111-2222-3333-4444-555555555555', metadata: { source: { local: true } } }))!;
  const [shown] = withBalanceCauses([own], [moment]);
  assert.equal(shown.data?.names, undefined);
  assert.deepEqual(own, { id: 'b', type: 'balance_changed', at: '2026-01-01T00:00:01.000Z', summary: 'aUEC +10', severity: 'info' });
});

test("an event's page is exactly /event/<uuid>", () => {
  assert.ok(isEventPage('/event/11111111-2222-3333-4444-555555555555'));
  for (const no of ['/event/1', '/event/11111111-2222-3333-4444-555555555555/x', '/event/11111111-2222-3333-4444-555555555555?auth=1', '/events', 'https://example.com/event/11111111-2222-3333-4444-555555555555', null]) assert.ok(!isEventPage(no), String(no));
});
