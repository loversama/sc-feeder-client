/**
 * The ship on the player's own Game.log rows comes from telemetry's boarding history, by the row's own time.
 * Made-up lines and times.
 */
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseLogContent } from '../../electron/modules/log-parser';
import { initializeEventProcessor, getGlobalKillEvents, noteShipFromTelemetry } from '../../electron/modules/event-processor';
import '../../electron/modules/server-connection';
import { ShipHistory } from '../../electron/modules/telemetry/ship-history';

process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-ship-'));
const T = Date.parse('2026-11-30T12:00:00.000Z');
const at = (s: number) => new Date(T + s * 1000).toISOString();
const zone = (s: number, n: number) => `<${at(s)}> [Notice] <SHUDEvent_OnNotification> Added notification "Leaving Armistice Zone - Caution Advised: " [${n}] to queue. New queue size: 1, MissionId: [00000000-0000-0000-0000-000000000000], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]`;

before(async () => {
  await initializeEventProcessor();
  noteShipFromTelemetry('RSI_Aurora_Mk2', T);
  noteShipFromTelemetry(null, T + 600_000);
  // the log is read later than telemetry saw it, as in the app
  await parseLogContent([zone(-60, 1), zone(120, 2), zone(900, 3), ''].join('\n'), true);
});

test("a row while seated gets that ship; before boarding and after leaving it stays unknown", async () => {
  const rows = (await getGlobalKillEvents(50)).filter((e: any) => e.eventType === 'location_change');
  const ship = (s: number) => rows.find((e: any) => e.timestamp === at(s))?.playerShip;
  assert.equal(ship(120), 'RSI_Aurora_Mk2');
  assert.equal(ship(-60), 'Unknown');
  assert.equal(ship(900), 'Unknown');
});

test('ship history: switching ships, a slightly early log line, and nothing before the history', () => {
  const h = new ShipHistory();
  h.entered('A', 1000);
  h.entered('B', 5000); // switched without leaving
  h.exited(9000);
  assert.equal(h.at(3000), 'A');
  assert.equal(h.at(6000), 'B');
  assert.equal(h.at(9500), undefined);
  assert.equal(h.at(-3000), 'A', 'a log line dated up to 5 s before telemetry noticed the boarding');
  assert.equal(h.at(-10_000), undefined);
  assert.equal(h.at(NaN), undefined);
});
