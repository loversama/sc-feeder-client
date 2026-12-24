/** The local history: upgrading a version 1 database, trimming, search. Uses the real better-sqlite3. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { EventDatabase } from '../../electron/modules/event-database';
import { seen } from './stubs/app-modules';

const T0 = Date.parse('2026-12-01T00:00:00Z');
const uuid = (n: number) => `5eed0000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const event = (id: string, ms: number, x: any = {}) => ({ id, timestamp: new Date(T0 + ms).toISOString(), killers: ['Environment'], victims: ['TestPilot'], deathType: 'Collision', eventDescription: 'A collision', isPlayerInvolved: true, ...x });

/** A database exactly as client 0.3.8 and earlier leave it. */
function v1(rows: any[]): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voidlog-db-'));
  process.env.FEED_TEST_DIR = dir;
  fs.mkdirSync(path.join(dir, 'data'));
  const db = new Database(path.join(dir, 'data', 'events.db'));
  db.exec(`
    CREATE TABLE events (id TEXT PRIMARY KEY, timestamp INTEGER NOT NULL, event_data TEXT NOT NULL, is_player_involved INTEGER NOT NULL, source TEXT NOT NULL, created_at INTEGER NOT NULL, fingerprint TEXT NOT NULL);
    CREATE VIRTUAL TABLE events_fts USING fts5(id UNINDEXED, content, content=events, content_rowid=rowid);
    CREATE TRIGGER events_fts_insert AFTER INSERT ON events BEGIN INSERT INTO events_fts(rowid, content) VALUES (new.rowid, new.event_data); END;
    CREATE TRIGGER events_fts_delete AFTER DELETE ON events BEGIN DELETE FROM events_fts WHERE rowid = old.rowid; END;
    CREATE TRIGGER events_fts_update AFTER UPDATE ON events BEGIN UPDATE events_fts SET content = new.event_data WHERE rowid = new.rowid; END;
    CREATE TABLE db_version (version INTEGER PRIMARY KEY, applied_at INTEGER NOT NULL);
    INSERT INTO db_version VALUES (1, 0);
  `);
  const ins = db.prepare('INSERT INTO events VALUES (?, ?, ?, 1, ?, 0, ?)');
  db.transaction(() => { for (const e of rows) ins.run(e.id, Date.parse(e.timestamp), JSON.stringify(e), 'local', 'f'); })();
  db.close();
  return path.join(dir, 'data', 'events.db');
}
const open = async (maxEvents?: number) => { const d = new EventDatabase({ maxEvents }); await d.initialize(); return d; };

test('a version 1 database over the limit saves again, and trimming works', async () => {
  v1(Array.from({ length: 60 }, (_, i) => event(`old_${i}`, i * 60_000)));
  seen.errors.length = 0;
  const db = await open(50);
  assert.equal(db.insertEvent(event('fresh', 100 * 60_000) as any), true);
  assert.deepEqual(seen.errors, []);
  assert.equal(db.getEventCount(), 50);
  assert.ok(db.getEventById('fresh'));
  assert.equal(db.getEventById('old_0'), null);
  db.close();
});

test('upgrading keeps history that is over the old 10,000 limit', async () => {
  v1(Array.from({ length: 10_050 }, (_, i) => event(`old_${i}`, i * 60_000)));
  const db = await open();
  db.insertEvent(event('fresh', 1) as any);
  assert.equal(db.getEventCount(), 10_051);
  db.close();
});

test('fake and doubled rows from earlier versions leave the feed but stay in the file', async () => {
  const fake = { killers: ['Unknown'], victims: ['Unknown'], deathType: 'Unknown', eventDescription: 'Unknown defeated Unknown', isPlayerInvolved: false };
  const file = v1([
    event('shop_1', 0, { killers: [], victims: [], deathType: 'Unknown', eventType: 'shop_transaction', eventDescription: 'Bought a magazine' }),
    event(uuid(1), 0, fake),
    event('vd410_1_2', 60_000),
    event(uuid(2), 60_000),
    event(uuid(3), 600_000, { victims: ['SomeoneElse'] }), // another player's death: only the server knew it
  ]);
  const db = await open();
  assert.deepEqual(db.getEvents({ limit: 50 }).events.map((e) => e.id).sort(), [uuid(3), 'shop_1', 'vd410_1_2'].sort());
  assert.deepEqual(db.searchEvents('defeated').events, []);
  assert.equal(db.getStats().totalEvents, 3);
  db.close();
  const raw = new Database(file, { readonly: true });
  assert.equal((raw.prepare('SELECT COUNT(*) n FROM events').get() as any).n, 5);
  raw.close();
});

const raw = (dir = process.env.FEED_TEST_DIR!) => new Database(path.join(dir, 'data', 'events.db'));

/** What client 0.3.8 runs on every start and every save, copied from its event-database.ts. */
const V038_SCHEMA = [
  `CREATE VIRTUAL TABLE IF NOT EXISTS events_fts USING fts5(id UNINDEXED, content, content=events, content_rowid=rowid)`,
  `CREATE TRIGGER IF NOT EXISTS events_fts_insert AFTER INSERT ON events BEGIN INSERT INTO events_fts(rowid, content) VALUES (new.rowid, new.event_data); END`,
  `CREATE TRIGGER IF NOT EXISTS events_fts_delete AFTER DELETE ON events BEGIN DELETE FROM events_fts WHERE rowid = old.rowid; END`,
  `CREATE TRIGGER IF NOT EXISTS events_fts_update AFTER UPDATE ON events BEGIN UPDATE events_fts SET content = new.event_data WHERE rowid = new.rowid; END`,
];
const V038_INSERT = 'INSERT OR REPLACE INTO events (id, timestamp, event_data, is_player_involved, source, created_at, fingerprint) VALUES (?, ?, ?, ?, ?, ?, ?)';
const V038_TRIM = 'DELETE FROM events WHERE rowid NOT IN (SELECT rowid FROM events ORDER BY timestamp DESC LIMIT ?)';

test('going back to client 0.3.8 deletes nothing, and coming forward again repairs what it left', async () => {
  v1(Array.from({ length: 60 }, (_, i) => event(`old_${i}`, i * 60_000)));
  (await open()).close(); // upgraded

  const old = raw();
  for (const sql of V038_SCHEMA) old.exec(sql);
  const save = (e: any) => old.prepare(V038_INSERT).run(e.id, Date.parse(e.timestamp), JSON.stringify(e), 1, 'local', Date.now(), 'f');
  assert.throws(() => old.prepare(V038_TRIM).run(10), /T\.content/, 'its clean-up still fails');
  save(event('from_old', 70 * 60_000, { location: 'Levski' }));
  save(event('from_old', 70 * 60_000, { location: 'Orison' })); // saved twice: its REPLACE must not trip over our index
  save(event(uuid(9), 70 * 60_000, { location: 'Orison' })); // and a doubled server copy
  assert.equal((old.prepare('SELECT COUNT(*) n FROM events').get() as any).n, 62);
  old.close();

  const db = await open();
  assert.equal(db.getEventCount(), 61);
  assert.deepEqual(db.searchEvents('orison').events.map((e) => e.id), ['from_old']);
  assert.equal(db.searchEvents('levski').total, 0);
  assert.equal(db.deleteEvent('from_old'), true);
  db.close();
  const file = raw();
  assert.deepEqual(file.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'events_fts%'").all(), []);
  file.close();
});

test('the limit never deletes an event saved since this start, however old, nor a hidden row', async () => {
  v1([event(uuid(1), 0, { killers: ['Unknown'], victims: ['Unknown'], deathType: 'Unknown' }), ...Array.from({ length: 10 }, (_, i) => event(`old_${i}`, (i + 1) * 60_000))]);
  const db = await open(10);
  db.insertEvent(event('imported', -86_400_000) as any); // older than everything
  assert.ok(db.getEventById('imported'));
  assert.equal(db.getEventById('old_0'), null);
  assert.equal(db.getEventCount(), 10);
  assert.ok(db.isHidden(uuid(1)));
  db.close();
});

test('a damaged row does not stop the upgrade, the list or search', async () => {
  v1([event('good', 0, { location: 'Levski' }), event('bad', 1000)]);
  const broken = raw();
  broken.exec('DROP TRIGGER events_fts_update');
  broken.prepare("UPDATE events SET event_data = '{\"id\": \"bad\", \"kil' WHERE id = 'bad'").run();
  broken.close();
  const db = await open();
  assert.deepEqual(db.getEvents({ limit: 10 }).events.map((e) => e.id), ['good']);
  assert.equal(db.searchEvents('levski').total, 1);
  assert.equal(db.insertEvent(event('next', 2000) as any), true);
  db.close();
});

test('search follows inserts, updates and deletes', async () => {
  v1([event('a', 0, { location: 'Levski' })]);
  const db = await open();
  assert.equal(db.searchEvents('levski').total, 1);
  db.insertEvent(event('a', 0, { location: 'Orison' }) as any);
  assert.equal(db.searchEvents('levski').total, 0);
  assert.equal(db.searchEvents('oris').total, 1);
  assert.equal(db.getEventCount(), 1);
  assert.equal(db.deleteEvent('a'), true);
  assert.equal(db.searchEvents('orison').total, 0);
  assert.equal(db.clearAllEvents(), true);
  db.close();
  const again = await open(); // the upgrade runs once
  assert.equal(again.getEventCount(), 0);
  again.close();
});

test('older pages reach every saved event: equal times, rows with nothing to show, no doubles', async () => {
  const junk = '<= UNINITIALIZED =>';
  v1(Array.from({ length: 400 }, (_, i) => event(`e_${String(i).padStart(3, '0')}`, Math.floor(i / 7) * 60_000, i % 3 ? {} : { eventType: 'mission_objective', killers: [], victims: [], objectiveText: junk, eventDescription: junk })));
  const db = await open();
  const all = db.getEvents({ limit: 1000 }).events.map((e) => e.id);
  const got: any[] = db.getEvents({ limit: 25 }).events;
  for (let more = true, pages = 0; more; pages++) {
    assert.ok(pages < 60, 'it never ends');
    const time = Math.min(...got.map((e) => Date.parse(e.timestamp)));
    const page = db.getEventsBefore({ time, ids: got.filter((e) => Date.parse(e.timestamp) === time).map((e) => e.id) }, 10);
    assert.ok(page.events.length === 10 || !page.hasMore);
    got.push(...page.events);
    more = page.hasMore;
  }
  assert.equal(new Set(got.map((e) => e.id)).size, got.length);
  assert.deepEqual(got.map((e) => e.id).sort(), all.sort());
  assert.ok(all.length < 400 && all.length > 200);
  db.close();
});
