/** The log file is small and rolls over: old events read by the thousand must not fill it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ZoneHistoryManager } from '../../electron/modules/zone-history-manager?real';
import { seen } from './stubs/app-modules';

process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-chatter-'));
const { initializeEventProcessor, processKillEvent } = await import('../../electron/modules/event-processor');

const event = (id: string) => ({ id, timestamp: '2026-12-20T10:00:00.000Z', killers: [], victims: [], eventType: 'mission_objective' as const, eventDescription: `Objective ${id}` });

test('an old event writes no line to the log file, a live one writes one', async () => {
  await initializeEventProcessor();
  seen.logged.length = 0;
  for (let i = 0; i < 20; i++) await processKillEvent(event(`old_${i}`), true);
  assert.deepEqual(seen.logged, []);
  await processKillEvent(event('live'), false);
  assert.equal(seen.logged.length, 1, seen.logged.join('\n'));
});

test('a zone that matches nothing is warned about once, not with every event there', async () => {
  const zones = new ZoneHistoryManager({ maxHistorySize: 5, persistToStorage: false, debugLogging: false });
  seen.logged.length = 0;
  const zone = { id: 'x', name: 'x', displayName: 'Nowhere Depot', classification: 'secondary', system: 'unknown', purpose: 'unknown' } as any;
  for (let i = 0; i < 20; i++) zones.matchSecondaryToPrimary(zone);
  assert.equal(seen.logged.filter((l) => l.includes('Nowhere Depot')).length, 1, seen.logged.join('\n'));
});
