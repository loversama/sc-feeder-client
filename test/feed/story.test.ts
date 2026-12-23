/** One crash, told by several lines over ten seconds: one row in the real feed, with the words kept up to date. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serverEventToClient } from '../../shared/feed-events';
import { parseLogContent, resetParserState } from '../../electron/modules/log-parser';
import { addOrUpdateEvent, getGlobalKillEvents, initializeEventProcessor } from '../../electron/modules/event-processor';
import { seen } from './stubs/app-modules';

test('a ride that ends in a crash is one row that grows', async () => {
  process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-story-'));
  await initializeEventProcessor();
  const login = fs.readFileSync(path.join(process.env.FEED_FIXTURES!, 'session-5.0.205.txt'), 'utf8').split('\n')[0];
  const at = (ms: number) => new Date(Date.now() - 60_000 + ms).toISOString();
  const [SHIP, ME, OWNER] = ['9000000000001', '200000000001', '200000000002'];
  await parseLogContent(login + '\n', false);
  const lines: string[] = [];
  const read = (text: string) => (lines.push(text), parseLogContent(text, false));
  await read(
    `<${at(0)}> [Notice] <Vehicle Destroyed> Vehicle 'ORIG_m80_${SHIP}' [${SHIP}] class 'ORIG_m80' (owner player [${OWNER}], driver [0]) destroyed: reason [Collision] level [0] -> [2] flags [4066] killer 'none' [0] authority [0] [Team_CGP4][Vehicle]\n` +
      `<${at(80)}> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'TestPilot' [${ME}] ejected from zone 'ORIG_m80_${SHIP}' [${SHIP}] to zone 'Stanton2_Orison' [9000000000003] due to previous zone being in a destroyed vehicle with detached interior. [Team_ActorFeatures][Actor]\n`,
  );
  const mine = async () => ((await getGlobalKillEvents(50)) as any[]).filter((e) => e.eventData?.vehicleId === SHIP);
  assert.equal((await mine())[0].eventDescription, "Somebody's M80 crashed and took you with it");
  const rung = seen.notifications.length;
  await read(
    `<${at(9500)}> [Notice] <CEntity::OnOwnerRemoved - unblock removal> Moving zone hosted child id = ${OWNER} name = Test_Ava to unblock removal of parent id = ${SHIP} name = ORIG_m80_${SHIP} into zone host id = 9000000000003 name = Stanton2_Orison [Team_EntitySystemTech]\n`,
  );
  const rows = await mine();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].eventDescription, "Test_Ava's M80 crashed and took you with it");
  assert.deepEqual(rows[0].victims, ['Test_Ava'], 'the placeholder gives way to the name');
  assert.equal(seen.notifications.length, rung, 'an update does not ring again');

  // the server's own "death" entry for the same moment joins the wreck, it is not a second row
  const death = serverEventToClient({ id: 'srv-1', type: 'death', timestamp: at(80), data: { playerHandle: 'TestPilot', victims: ['TestPilot'], deathDetails: { fromZone: `ORIG_m80_${SHIP}`, reason: 'previous zone being in a destroyed vehicle with detached interior' } } }, 'TestPilot')!;
  await addOrUpdateEvent(death, 'server');
  const all = (await getGlobalKillEvents(50)) as any[];
  assert.equal(all.length, 1, all.map((e) => e.eventDescription).join(' | '));
  assert.equal(all[0].eventDescription, "Test_Ava's M80 crashed and took you with it");

  // a restart in the middle of the session: the whole log again, silently, changes nothing on screen
  const before = JSON.stringify(all[0]);
  const [sent, rang] = [seen.renderer.length, seen.notifications.length];
  resetParserState();
  await parseLogContent(login + '\n', true);
  await parseLogContent(lines.join(''), true);
  const after = (await getGlobalKillEvents(50)) as any[];
  assert.equal(after.length, 1);
  assert.equal(after[0].eventDescription, all[0].eventDescription);
  assert.equal(seen.notifications.length, rang);
  const changed = (await getGlobalKillEvents(50)) as any[];
  assert.deepEqual(JSON.parse(JSON.stringify(changed[0])), JSON.parse(before));
  assert.equal(seen.renderer.length, sent, "nothing is sent to the window again");
});
