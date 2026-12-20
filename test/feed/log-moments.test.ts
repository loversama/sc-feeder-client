/**
 * The real path for the Telemetry page's Game.log moments: Game.log lines -> parser -> event store -> LogMoments,
 * and a purchase naming the balance change next to it. fixtures/session-5.0.205.txt: names and ids replaced.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLogContent } from '../../electron/modules/log-parser';
import { initializeEventProcessor, getCurrentEventStore, getGlobalKillEvents } from '../../electron/modules/event-processor';
import '../../electron/modules/server-connection';
import { LogMoments, withBalanceCauses } from '../../electron/modules/telemetry/log-moments';

const LOG = fs.readFileSync(path.join(process.env.FEED_FIXTURES!, 'session-5.0.205.txt'), 'utf8');
process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-moments-'));
// The fixture's clock, so its rows count as this session.
const LAST = Date.parse('2026-12-19T10:15:00Z');
const live = new LogMoments({ now: () => LAST });
let changes = 0;

before(async () => {
  await initializeEventProcessor();
  getCurrentEventStore()!.on('event-added', (e) => live.add(e) && changes++);
  getCurrentEventStore()!.on('event-updated', (e) => live.add(e) && changes++);
  await parseLogContent(LOG, false);
});

test('rows the parser stored reach the page as they happen, and from the store on a late start', async () => {
  assert.ok(changes > 0);
  const tags = new Set(live.events.map((e) => e.data?.tag));
  for (const t of ['Shop', 'Contract', 'Hangar']) assert.ok(tags.has(t), `${t}: ${[...tags].join(', ')}`);
  assert.ok(!live.events.some((e) => /died|destroyed/i.test(e.summary)), 'deaths stay with telemetry');
  const late = new LogMoments({ now: () => LAST });
  for (const e of await getGlobalKillEvents(200)) late.add(e);
  assert.deepEqual(late.events.map((e) => e.id).sort(), live.events.map((e) => e.id).sort());
});

test('a purchase names the balance change right after it', () => {
  const buy = live.events.find((e) => e.type === 'log_shop_transaction')!;
  const at = new Date(Date.parse(buy.at) + 900).toISOString();
  const [bal] = withBalanceCauses([{ id: 'b', type: 'balance_changed', at, severity: 'info', summary: 'aUEC -1,000', data: { delta: -1000, localOnly: true } }], live.events);
  assert.match(bal.summary, /^aUEC -1,000 · purchase: /);
});
