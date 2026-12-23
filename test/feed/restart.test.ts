/**
 * Closing and reopening VOIDLOG. The first start runs in its own process; this process is the second start, with
 * the same data folder, the same Game.log and the server's late copies.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseLogContent } from '../../electron/modules/log-parser';
import { getGlobalKillEvents, getKillEvents, initializeEventProcessor } from '../../electron/modules/event-processor';
import '../../electron/modules/server-connection';
import { seen } from './stubs/app-modules';

const fx = (n: string) => fs.readFileSync(path.join(process.env.FEED_FIXTURES!, n), 'utf8');
const END = '<2026-12-19T10:14:30.000Z> [Notice] <Idle> nothing\n';
/** The session, moved so that it ended a minute ago: "recent" must not be what saves us from the noise. */
const shift = Number(process.env.SHIFT ?? Date.now() - 60_000 - Date.parse('2026-12-19T10:14:30Z'));
const moved = (s: string) => s.replace(/2026-12-19T\d\d:\d\d:\d\d\.\d{3}Z/g, (t) => new Date(Date.parse(t) + shift).toISOString());
const LOG = moved(fx('session-5.0.205.txt') + END);
const COPIES: any[] = JSON.parse(moved(fx('server-copies.json')));
const fromServer = async (e: any) => { seen.serverHandlers.get('processed_event')!(structuredClone(e)); await new Promise((r) => setTimeout(r, 12)); };
const rows = async () => (await getGlobalKillEvents(500)) as any[];

if (process.env.FIRST_START) {
  await initializeEventProcessor();
  await parseLogContent(LOG, false);
  for (const c of COPIES.slice(0, 5)) await fromServer(c); // the rest is still queued on the server
  process.exit(0);
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-restart-'));
process.env.FEED_TEST_DIR = dir;

test('second start: nothing rings, nothing is added, every event is saved once', async () => {
  const first = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, FIRST_START: '1', SHIFT: String(shift) }, encoding: 'utf8' });
  assert.equal(first.status, 0, first.stderr);

  await initializeEventProcessor();
  const before = (await rows()).map((e) => e.id);
  assert.equal(before.length, 27);
  for (const c of COPIES.slice(5)) await fromServer(c); // late copies, before this start has read the log
  await parseLogContent(LOG, true);
  for (const c of COPIES) await fromServer(c); // and the whole set again, for the re-sent log

  assert.deepEqual((await rows()).map((e) => e.id), before, 'same rows, same order');
  assert.ok(seen.renderer.length > 0);
  assert.deepEqual(seen.renderer.filter((d) => d.isNew || d.announce).map((d) => d.event.eventDescription), []);
  assert.deepEqual(seen.notifications.filter((n) => !/Kill Feed/.test(n)), []);
  assert.equal(seen.csv.length, 0);
  assert.equal((await rows()).filter((e) => e.metadata.source.server && e.metadata.source.local).length, COPIES.length);
});

test('the same log and the same copies again change nothing in the feed', async () => {
  const sent = seen.renderer.length;
  await parseLogContent(LOG, true);
  for (const c of COPIES) await fromServer(c);
  assert.deepEqual(seen.renderer.slice(sent).map((d) => d.event.eventDescription), []);
});

test('your own events stay newest first by when they happened, also two in one second', async () => {
  const mine = (await getKillEvents(500)) as any[];
  const times = mine.map((e) => Date.parse(e.timestamp));
  assert.ok(mine.length > 3);
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
});

test('something that happened while VOIDLOG was closed is added at its time, without sound', async () => {
  const at = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
  const zone = (ts: string, n: number) => `<${ts}> [Notice] <SHUDEvent_OnNotification> Added notification "Entering Private Property: " [${n}] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]\n`;
  const closed = at(20 * 60_000);
  await parseLogContent(zone(closed, 40), true);
  const list = await rows();
  const i = list.findIndex((e) => e.timestamp === closed);
  assert.ok(i > 0, 'in its place in time, not on top');
  assert.equal(seen.renderer.at(-1).announce, false);
  const live = at(500);
  await parseLogContent(zone(live, 41), false);
  assert.equal(seen.renderer.at(-1).announce, true, 'a live event right after a start still counts as news');
});

test('a live death: one notification and one CSV line, also when the server repeats it', async () => {
  const ts = new Date(Date.now() - 200).toISOString();
  const line = LOG.split('\n').find((l) => l.includes('<Vehicle Destroyed>'))!.replace(/^<[^>]+>/, `<${ts}>`).replaceAll('900000000001', '900000000002');
  const [n, csv] = [seen.notifications.length, seen.csv.length];
  await parseLogContent(line + '\n', false);
  const c = structuredClone(COPIES.find((e) => e.type === 'vehicle_destruction'));
  Object.assign(c, { id: '5eed0000-0000-4000-8000-0000000000cc', correlationId: 'vd410_900000000002_2', timestamp: ts });
  c.data.vehicleId = '900000000002';
  await fromServer(c);
  assert.deepEqual([seen.notifications.length, seen.csv.length], [n + 1, csv + 1]);
});

test('a late server copy of a death we never saw is history: no notification, no CSV line', async () => {
  const c = structuredClone(COPIES.find((e) => e.type === 'vehicle_destruction'));
  Object.assign(c, { id: '5eed0000-0000-4000-8000-0000000000dd', correlationId: 'vd410_777_2', timestamp: new Date(Date.now() - 3 * 3_600_000).toISOString() });
  c.data.vehicleId = '777';
  const [n, csv] = [seen.notifications.length, seen.csv.length];
  await fromServer(c);
  assert.ok((await rows()).some((e) => e.id === c.id));
  assert.deepEqual([seen.notifications.length, seen.csv.length], [n, csv]);
});
