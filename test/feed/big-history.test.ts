/** Saving an event must cost the same with a long history as with a short one: the main process waits for it. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { EventDatabase } from '../../electron/modules/event-database';
import { EventStore } from '../../electron/modules/event-store';

const T0 = Date.parse('2026-12-01T00:00:00Z');
const event = (id: string, ms: number) => ({ id, timestamp: new Date(T0 + ms).toISOString(), killers: [], victims: [], deathType: 'Unknown', eventDescription: `Objective ${id}`, isPlayerInvolved: true, eventType: 'mission_objective', eventData: { note: 'x'.repeat(900) } });

test('with 29,000 events saved, the next ones do not count them all again', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-big-'));
  process.env.FEED_TEST_DIR = dir;
  const first = new EventDatabase();
  await first.initialize();
  first.close();
  const file = fs.readdirSync(dir, { recursive: true }).map(String).find((f) => f.endsWith('events.db'))!;
  const raw = new Database(path.join(dir, file));
  const ins = raw.prepare("INSERT INTO events (id, timestamp, event_data, is_player_involved, source, created_at, fingerprint) VALUES (?, ?, ?, 1, 'local', 0, ?)");
  raw.transaction(() => { for (let i = 0; i < 29_000; i++) { const e = event(`old_${i}`, i * 60_000); ins.run(e.id, Date.parse(e.timestamp), JSON.stringify(e), `f${i}`); } })();
  raw.close();

  const store = new EventStore();
  await store.initialize();
  const db = (store as any).database;
  let counted = 0;
  for (const name of ['getEventCount', 'getStats']) {
    const real = db[name]?.bind(db);
    if (real) db[name] = (...a: unknown[]) => { counted++; return real(...a); };
  }
  const start = performance.now();
  for (let i = 0; i < 40; i++) await store.addEvent(event(`new_${i}`, 30_000 * 60_000 + i * 60_000) as any, 'local', { silent: true });
  console.log(`# ${((performance.now() - start) / 40).toFixed(1)} ms per event`);
  assert.equal(db.getEventById('new_39')?.id, 'new_39');
  assert.ok(counted <= 1, `counted the whole history ${counted} times for 40 events`);
  store.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
