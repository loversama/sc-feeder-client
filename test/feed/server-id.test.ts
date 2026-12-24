/** voidlog.gg's id of an event reaches the stored row: without it a click cannot open the event's page. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serverEventToClient } from '../../shared/feed-events';
import { getGlobalKillEvents, initializeEventProcessor, processKillEvent } from '../../electron/modules/event-processor';

test('a server event keeps its id on the way into the feed, and a later copy does not lose it', async () => {
  process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-id-'));
  await initializeEventProcessor();
  const id = '11111111-2222-4333-8444-555555555555';
  const event = serverEventToClient({ id, type: 'player_kill', timestamp: new Date().toISOString(), data: { killers: ['Test_Gus'], victims: ['Test_Fen'] } }, 'TestPilot')!;
  await processKillEvent(event, true, 0, 'server');
  const stored = async () => ((await getGlobalKillEvents(50)) as any[]).filter((e) => e.victims?.[0] === 'Test_Fen');
  assert.deepEqual((await stored()).map((e) => e.serverId), [id]);
  const { serverId: _gone, ...again } = event;
  await processKillEvent(again, true, 0, 'server');
  assert.deepEqual((await stored()).map((e) => e.serverId), [id]);
});
