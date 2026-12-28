/** A whole Game.log is one call: the app has to stay alive while it is read. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

process.env.FEED_TEST_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-slice-'));
const { parseLogContent, oldLogReader, getCurrentUsername, resetParserState } = await import('../../electron/modules/log-parser');

/** Lines that are no events, as most of a Game.log is: nothing in them would ever make the parser wait by itself. */
const noise = Array.from({ length: 60_000 }, (_, i) => `<2026-12-20T10:00:00.000Z> [Notice] <Streaming> Entity [OBJ_${i}] in zone [OOC_Stanton_2b_Daymar] state changed, pos x: 123.4 y: 5.6 z: 7.8 [Team_GameServices][Physics]`).join('\n');
const login = (name: string) => `<2026-12-20T09:00:00.000Z> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid 200000000001 - accountId 3 - name ${name} - state STATE_CURRENT [Team_GameServices][Login]\n`;

/** Runs `parse` and reports how often the app got a turn meanwhile, and what it saw then. */
async function watched(parse: () => Promise<void>) {
  const seen: Array<string | null> = [];
  let going = true;
  const look = () => { if (going) { seen.push(getCurrentUsername()); setImmediate(look); } };
  setImmediate(look);
  await parse();
  going = false;
  return seen;
}

test('the app gets turns while a big log is read', async () => {
  resetParserState();
  const seen = await watched(() => parseLogContent(login('Test_Ava') + noise, true));
  assert.ok(seen.length >= 3, `only ${seen.length} turns in the whole log`);
  assert.equal(getCurrentUsername(), 'Test_Ava');
});

test('while an old log is read, a pause shows the live name, not the old one', async () => {
  resetParserState();
  await parseLogContent(login('Test_Ava'), true);
  const seen = await watched(() => oldLogReader()(login('Test_Bo') + noise));
  assert.ok(seen.length >= 3, `only ${seen.length} turns in the old log`);
  assert.deepEqual([...new Set(seen)], ['Test_Ava']);
  assert.equal(getCurrentUsername(), 'Test_Ava');
});
