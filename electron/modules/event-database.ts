import Database from 'better-sqlite3';
import { withoutPlaceholder } from '../../shared/placeholder.ts';
import { app } from 'electron';
import path from 'path';
import fs from 'fs';
import type { KillEvent } from '../../shared/types';
import * as logger from './logger';
import { MATCH_WINDOW_MS, isSameMoment } from '../../shared/feed-events';
import { withItemName } from './item-names';
import { MONEY_EVENT_TYPES } from '../../shared/spending-live';
import { spendingChanged } from './spending-live';

const MODULE_NAME = 'EventDatabase';

// Database schema version for migrations
// 2: search index rebuilt (the old one broke every UPDATE and DELETE), `hidden` column, fake rows hidden
const DB_VERSION = 2;

/** An event's type; the same expression in the index and the query. NULL for a damaged row. */
const EVENT_TYPE = `CASE WHEN json_valid(event_data) THEN json_extract(event_data, '$.eventType') END`;

/** What search looks at. Plain text fields, plus the structured extras (item, shop, contract, ...). */
const searchText = (row: string) => `CASE WHEN NOT json_valid(${row}.event_data) THEN '' ELSE
  coalesce(json_extract(${row}.event_data, '$.eventDescription'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.killers'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.victims'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.eventType'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.deathType'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.vehicleType'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.vehicleModel'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.location'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.destination'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.weapon'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.victimOrg'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.partyMember'), '') || ' ' ||
  coalesce(json_extract(${row}.event_data, '$.eventData'), '') END`;

/**
 * The search index. Its names are NOT the version 1 names (events_fts, events_fts_insert, ...): clients up to 0.3.8
 * create those with IF NOT EXISTS, and with a working index under them their old clean-up would start to work and
 * delete everything beyond 10,000 events. With their own broken index back, their deletes keep failing, as before.
 */
const DROP_V1_INDEX = `
  DROP TRIGGER IF EXISTS events_fts_insert;
  DROP TRIGGER IF EXISTS events_fts_delete;
  DROP TRIGGER IF EXISTS events_fts_update;
  DROP TABLE IF EXISTS events_fts;
`;
const DROP_INDEX = `
  DROP TRIGGER IF EXISTS events_search_insert;
  DROP TRIGGER IF EXISTS events_search_delete;
  DROP TRIGGER IF EXISTS events_search_update;
  DROP TABLE IF EXISTS events_search;
`;

// Interface for database operations
export interface EventQuery {
  limit?: number;
  offset?: number;
  playerOnly?: boolean;
  searchQuery?: string;
  startDate?: Date;
  endDate?: Date;
  source?: 'local' | 'server' | 'merged' | 'both';
}

export interface EventSearchResult {
  events: KillEvent[];
  total: number;
  hasMore: boolean;
}

// Interface for raw database row
interface EventRow {
  id: string;
  timestamp: number;
  event_data: string;
  is_player_involved: number;
  source: string;
  created_at: number;
  fingerprint: string;
}

/**
 * EventDatabase handles persistent storage of events using SQLite with full-text search.
 * Keeps about the newest 50,000 events (see trim()).
 */
export class EventDatabase {
  private db: Database.Database;
  private dbPath: string;
  private isInitialized = false;

  // Prepared statements for performance
  /** Events of one type already read and parsed, newest first; kept up to date by every write below. */
  private byType = new Map<string, KillEvent[]>();
  private insertEventStmt!: Database.Statement;
  private updateEventStmt!: Database.Statement;
  private getEventByIdStmt!: Database.Statement;
  private getEventsStmt!: Database.Statement;
  private getPlayerEventsStmt!: Database.Statement;
  private searchEventsStmt!: Database.Statement;
  private deleteOldEventsStmt!: Database.Statement;
  private getEventCountStmt!: Database.Statement;
  /** One save adds one row at most: no need to count again before this many. */
  private savesUntilCount = 0;
  private deleteEventByIdStmt!: Database.Statement;

  /**
   * The old limit of 10,000 was never enforced (its DELETE always failed), so players have more history
   * than that. Enforcing it now would delete it: the limit is higher instead.
   */
  private readonly MAX_LOCAL_EVENTS: number;
  private readonly startedAt = Date.now();

  constructor(options: { maxEvents?: number } = {}) {
    this.MAX_LOCAL_EVENTS = options.maxEvents ?? 50_000;
    // Create database in app's userData directory
    const userDataPath = app.getPath('userData');
    const dbDir = path.join(userDataPath, 'data');
    
    // Ensure directory exists
    if (!fs.existsSync(dbDir)) {
      fs.mkdirSync(dbDir, { recursive: true });
    }

    this.dbPath = path.join(dbDir, 'events.db');
    logger.path(MODULE_NAME, 'SQLite Database Location', this.dbPath);

    // Initialize database connection
    this.db = new Database(this.dbPath);
    logger.database(MODULE_NAME, 'SQLite database connection established');
    
    // Check SQLite compile options for FTS5
    try {
      const compileOptions = this.db.prepare("SELECT json_group_array(compile_options) as opts FROM pragma_compile_options()").get() as any;
      const hasEnableFTS5 = compileOptions?.opts?.includes('ENABLE_FTS5');
      const hasOmitFTS5 = compileOptions?.opts?.includes('OMIT_FTS5');
      logger.debug(MODULE_NAME, `SQLite compile options - FTS5 enabled: ${hasEnableFTS5}, FTS5 omitted: ${hasOmitFTS5}`);
    } catch (error) {
      logger.debug(MODULE_NAME, 'Could not check SQLite compile options');
    }
    
    this.db.pragma('journal_mode = WAL'); // Enable WAL mode for better performance
    this.db.pragma('synchronous = NORMAL'); // Balance between safety and speed
    this.db.pragma('cache_size = 10000'); // Increase cache size
    this.db.pragma('temp_store = MEMORY'); // Store temporary tables in memory
  }

  /**
   * Initialize database with schema and prepared statements
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      logger.database(MODULE_NAME, 'Initializing SQLite database with FTS5 search capabilities...');

      logger.debug(MODULE_NAME, 'Creating/verifying database schema...');
      this.createTables();
      this.migrate();
      logger.database(MODULE_NAME, 'Database schema created/verified successfully');

      // Prepare statements for better performance
      logger.debug(MODULE_NAME, 'Preparing SQL statements...');
      this.prepareStatements();
      logger.debug(MODULE_NAME, 'SQL statements prepared successfully');

      // Perform maintenance
      logger.debug(MODULE_NAME, 'Performing database maintenance...');
      this.performMaintenance();
      logger.debug(MODULE_NAME, 'Database maintenance completed');

      this.isInitialized = true;
      logger.success(MODULE_NAME, 'EventDatabase initialized successfully with FTS5 search');
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to initialize database:', error);
      logger.error(MODULE_NAME, 'Error details:', {
        message: error instanceof Error ? error.message : 'Unknown error',
        stack: error instanceof Error ? error.stack : undefined,
        dbPath: this.dbPath
      });
      throw error;
    }
  }

  /** Tables and indexes every version has. The search index is created by migrate(). */
  private createTables(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS events (
        id TEXT PRIMARY KEY,
        timestamp INTEGER NOT NULL,
        event_data TEXT NOT NULL,
        is_player_involved INTEGER NOT NULL,
        source TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        fingerprint TEXT NOT NULL,
        hidden INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_events_timestamp ON events(timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_events_player ON events(is_player_involved, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_events_source ON events(source, timestamp DESC);
      CREATE INDEX IF NOT EXISTS idx_events_fingerprint ON events(fingerprint);
      CREATE INDEX IF NOT EXISTS idx_events_created_at ON events(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_events_type ON events(${EVENT_TYPE}, timestamp DESC);
      CREATE TABLE IF NOT EXISTS db_version (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
  }

  private schemaVersion(): number {
    const row = this.db.prepare('SELECT MAX(version) AS version FROM db_version').get() as { version: number | null };
    return row.version ?? 0;
  }

  /**
   * Version 2. The version 1 search index declared `content=events`, which makes FTS5 read a column named
   * "content" from the events table. There is none, so every statement that had to read the old text
   * (each UPDATE and DELETE, through the triggers) failed with "no such column: T.content": history was
   * never trimmed, and once over the limit every insert was reported as failed although it was stored.
   */
  private migrate(): void {
    const from = this.schemaVersion();
    // Version 1 objects in an upgraded file: an older client ran in between and saved server copies its own way.
    const olderClientRan = !!this.db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'events_fts'").get();
    if (from >= DB_VERSION && !olderClientRan) return;
    const started = Date.now();
    this.db.transaction(() => {
      const columns = (this.db.prepare('PRAGMA table_info(events)').all() as { name: string }[]).map((c) => c.name);
      if (!columns.includes('hidden')) this.db.exec('ALTER TABLE events ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0');
      this.db.exec(DROP_V1_INDEX + DROP_INDEX);
      const hidden = this.hideFakeRows();
      this.createSearchIndex();
      this.db.prepare('INSERT OR REPLACE INTO db_version (version, applied_at) VALUES (?, ?)').run(DB_VERSION, Date.now());
      logger.info(MODULE_NAME, `Database migrated from version ${from} to ${DB_VERSION} in ${Date.now() - started} ms (${hidden.placeholders} non-death rows and ${hidden.twins} duplicate rows hidden)`);
    })();
  }

  /**
   * Earlier clients stored the server's copy of an event as a second row: "Unknown defeated Unknown" when
   * it was not a death, or a twin of the local row when it was. Those rows hold nothing of their own, so
   * they leave the feed. They are hidden, not deleted.
   */
  private hideFakeRows(): { placeholders: number; twins: number } {
    const uuid = "id GLOB '[0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f][0-9a-f]-[0-9a-f][0-9a-f][0-9a-f][0-9a-f]-*'";
    const placeholders = this.db.prepare(`
      UPDATE events SET hidden = 1
      WHERE hidden = 0 AND ${uuid} AND json_valid(event_data)
        AND json_extract(event_data, '$.eventType') IS NULL
        AND json_extract(event_data, '$.deathType') = 'Unknown'
        AND json_extract(event_data, '$.killers') = '["Unknown"]'
        AND json_extract(event_data, '$.victims') = '["Unknown"]'
    `).run().changes;
    const twins = this.db.prepare(`
      UPDATE events SET hidden = 1
      WHERE hidden = 0 AND ${uuid} AND json_valid(event_data)
        AND json_extract(event_data, '$.eventType') IS NULL
        AND EXISTS (
          SELECT 1 FROM events AS mine
          WHERE mine.timestamp BETWEEN events.timestamp - 2000 AND events.timestamp + 2000
            AND mine.id <> events.id AND NOT (mine.${uuid}) AND json_valid(mine.event_data)
            AND json_extract(mine.event_data, '$.eventType') IS NULL
            AND json_extract(mine.event_data, '$.victims') = json_extract(events.event_data, '$.victims')
            AND json_extract(mine.event_data, '$.deathType') = json_extract(events.event_data, '$.deathType')
        )
    `).run().changes;
    return { placeholders, twins };
  }

  /** Search index that keeps no copy of the text and is maintained by triggers. */
  private createSearchIndex(): void {
    try {
      this.db.exec(`
        CREATE VIRTUAL TABLE events_search USING fts5(content, content='', contentless_delete=1);
        INSERT INTO events_search(rowid, content) SELECT rowid, ${searchText('events')} FROM events WHERE hidden = 0;
        CREATE TRIGGER events_search_insert AFTER INSERT ON events BEGIN
          DELETE FROM events_search WHERE rowid = new.rowid;
          INSERT INTO events_search(rowid, content) VALUES (new.rowid, ${searchText('new')});
        END;
        CREATE TRIGGER events_search_delete AFTER DELETE ON events BEGIN
          DELETE FROM events_search WHERE rowid = old.rowid;
        END;
        CREATE TRIGGER events_search_update AFTER UPDATE ON events BEGIN
          DELETE FROM events_search WHERE rowid = old.rowid;
          INSERT INTO events_search(rowid, content) VALUES (new.rowid, ${searchText('new')});
        END;
      `);
    } catch (error) {
      // Search falls back to LIKE; saving must never depend on the index.
      logger.error(MODULE_NAME, 'Failed to create the search index:', error);
      this.db.exec(DROP_INDEX);
    }
  }

  /**
   * Prepare SQL statements for better performance
   */
  private prepareStatements(): void {
    logger.debug(MODULE_NAME, 'Preparing SQL statements...');

    this.insertEventStmt = this.db.prepare(`
      INSERT INTO events (id, timestamp, event_data, is_player_involved, source, created_at, fingerprint)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        timestamp = excluded.timestamp, event_data = excluded.event_data, is_player_involved = excluded.is_player_involved,
        source = excluded.source, fingerprint = excluded.fingerprint
    `);

    this.updateEventStmt = this.db.prepare(`
      UPDATE events 
      SET event_data = ?, is_player_involved = ?, source = ?, fingerprint = ?
      WHERE id = ?
    `);

    this.getEventByIdStmt = this.db.prepare(`
      SELECT * FROM events WHERE id = ?
    `);

    this.getEventsStmt = this.db.prepare(`
      SELECT * FROM events 
      WHERE hidden = 0
      ORDER BY timestamp DESC 
      LIMIT ? OFFSET ?
    `);

    this.getPlayerEventsStmt = this.db.prepare(`
      SELECT * FROM events 
      WHERE is_player_involved = 1 AND hidden = 0
      ORDER BY timestamp DESC 
      LIMIT ? OFFSET ?
    `);

    // Only prepare FTS5 search statement if FTS5 is available
    try {
      this.searchEventsStmt = this.db.prepare(`
        SELECT events.* FROM events
        JOIN events_search ON events.rowid = events_search.rowid
        WHERE events_search MATCH ? AND events.hidden = 0
        ORDER BY timestamp DESC
        LIMIT ? OFFSET ?
      `);
      logger.debug(MODULE_NAME, 'FTS5 search statement prepared successfully');
    } catch (error) {
      logger.warn(MODULE_NAME, 'Failed to prepare FTS5 search statement:', error);
      // Create a dummy statement that will always fail, forcing fallback to LIKE search
      this.searchEventsStmt = {
        all: () => { throw new Error('FTS5 not available'); }
      } as any;
    }

    this.deleteOldEventsStmt = this.db.prepare(`
      DELETE FROM events WHERE rowid IN (
        SELECT rowid FROM events WHERE hidden = 0 AND created_at < ? ORDER BY timestamp ASC LIMIT ?
      )
    `);

    this.getEventCountStmt = this.db.prepare(`
      SELECT COUNT(*) as count FROM events WHERE hidden = 0
    `);

    this.deleteEventByIdStmt = this.db.prepare(`
      DELETE FROM events WHERE id = ?
    `);

    logger.debug(MODULE_NAME, 'SQL statements prepared successfully');
  }

  /**
   * Perform database maintenance (vacuum, analyze, cleanup)
   */
  private performMaintenance(): void {
    try {
      this.trim();

      logger.debug(MODULE_NAME, 'Database maintenance completed');
    } catch (error) {
      logger.warn(MODULE_NAME, 'Database maintenance failed:', error);
    }
  }

  /**
   * Insert or update an event in the database
   */
  insertEvent(event: KillEvent, source: 'local' | 'server' | 'merged' | 'both' = 'local'): boolean {
    if (!this.isInitialized) {
      throw new Error('Database not initialized');
    }

    try {
      const now = Date.now();
      const timestamp = new Date(event.timestamp).getTime();
      const eventData = JSON.stringify(event);
      const isPlayerInvolved = event.isPlayerInvolved ? 1 : 0;
      
      // Create fingerprint for duplicate detection
      const fingerprint = this.createEventFingerprint(event);

      const result = this.insertEventStmt.run(
        event.id,
        timestamp,
        eventData,
        isPlayerInvolved,
        source,
        now,
        fingerprint
      );

      if (result.changes > 0) {
        logger.debug(MODULE_NAME, `Inserted event: ${event.id} (source: ${source})`);
        this.written(event.id, event.eventType);
        
        // The event is stored: a failing cleanup is its own problem, never a failed save.
        try {
          this.trim();
        } catch (error) {
          logger.error(MODULE_NAME, 'Could not remove old events:', error);
        }

        return true;
      }
      return false;
    } catch (error) {
      logger.error(MODULE_NAME, `Failed to insert event ${event.id}:`, error);
      return false;
    }
  }

  /**
   * Deletes history beyond the limit: the events that happened longest ago, for good. Events saved since this
   * start are never deleted, however old they are (an imported log backup), so the file can be over the limit
   * until the next start. Hidden rows do not count and are not deleted.
   * Counting reads the whole table (0.04 s at 29,000 events), so it waits until the limit can have been reached.
   */
  private trim(): void {
    if (!this.isInitialized || --this.savesUntilCount > 0) return;
    const excess = this.getEventCount() - this.MAX_LOCAL_EVENTS;
    this.savesUntilCount = Math.max(-excess, Math.floor(this.MAX_LOCAL_EVENTS / 500));
    if (excess <= 0) return;
    const deleted = this.deleteOldEventsStmt.run(this.startedAt, excess).changes;
    if (deleted) this.forgetTypes();
    if (deleted) logger.info(MODULE_NAME, `Removed the ${deleted} oldest events (keeping ${this.MAX_LOCAL_EVENTS})`);
  }

  /** A row hidden by the upgrade (a fake or doubled one). It stays hidden if the server sends that id again. */
  isHidden(id: string): boolean {
    return this.isInitialized && !!this.db.prepare('SELECT 1 FROM events WHERE id = ? AND hidden = 1').get(id);
  }

  /**
   * Get an event by ID
   */
  getEventById(id: string): KillEvent | null {
    if (!this.isInitialized) {
      throw new Error('Database not initialized');
    }

    try {
      const row = this.getEventByIdStmt.get(id) as EventRow | undefined;
      if (row) {
        return this.parseEventRow(row);
      }
      return null;
    } catch (error) {
      logger.error(MODULE_NAME, `Failed to get event ${id}:`, error);
      return null;
    }
  }

  /**
   * Get events with pagination and filtering
   */
  getEvents(query: EventQuery = {}): EventSearchResult {
    if (!this.isInitialized) {
      throw new Error('Database not initialized');
    }

    try {
      const {
        limit = 25,
        offset = 0,
        playerOnly = false,
        searchQuery,
        startDate,
        endDate
      } = query;

      let rows: EventRow[] = [];
      let totalCount = 0;

      if (searchQuery) {
        try {
          // Try full-text search first
          const searchTerm = this.prepareSearchQuery(searchQuery);
          rows = this.searchEventsStmt.all(searchTerm, limit, offset) as EventRow[];
          
          // Get total count for search (approximate)
          const countResult = this.db.prepare(`
            SELECT COUNT(*) as count FROM events
            JOIN events_search ON events.rowid = events_search.rowid
            WHERE events_search MATCH ? AND events.hidden = 0
          `).get(searchTerm) as { count: number };
          totalCount = countResult.count;
        } catch (error) {
          // Fallback to LIKE search if FTS5 is not available
          logger.warn(MODULE_NAME, 'FTS5 search failed, falling back to LIKE search:', error);
          const likePattern = `%${searchQuery}%`;
          
          rows = this.db.prepare(`
            SELECT * FROM events 
            WHERE event_data LIKE ? AND hidden = 0 
            ORDER BY timestamp DESC 
            LIMIT ? OFFSET ?
          `).all(likePattern, limit, offset) as EventRow[];
          
          const countResult = this.db.prepare(`
            SELECT COUNT(*) as count FROM events 
            WHERE event_data LIKE ? AND hidden = 0
          `).get(likePattern) as { count: number };
          totalCount = countResult.count;
        }
      } else if (playerOnly) {
        // Player-involved events only
        rows = this.getPlayerEventsStmt.all(limit, offset) as EventRow[];
        
        const countResult = this.db.prepare('SELECT COUNT(*) as count FROM events WHERE is_player_involved = 1 AND hidden = 0').get() as { count: number };
        totalCount = countResult.count;
      } else {
        // All events
        rows = this.getEventsStmt.all(limit, offset) as EventRow[];
        totalCount = this.getEventCount();
      }

      const events = this.parseRows(rows);
      const hasMore = (offset + events.length) < totalCount;

      return {
        events,
        total: totalCount,
        hasMore
      };
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to get events:', error);
      return {
        events: [],
        total: 0,
        hasMore: false
      };
    }
  }

  /**
   * The next `limit` events that happened at or before `before.time`, newest first, without the ones in `before.ids`
   * (what the feed already shows of that moment). Rows that have nothing to show are passed over and never end a page.
   */
  getEventsBefore(before: { time: number; ids: string[] }, limit = 25): { events: KillEvent[]; hasMore: boolean } {
    if (!this.isInitialized) throw new Error('Database not initialized');
    const have = new Set(before.ids);
    const events: KillEvent[] = [];
    const stmt = this.db.prepare('SELECT * FROM events WHERE hidden = 0 AND timestamp <= ? ORDER BY timestamp DESC, id ASC LIMIT ? OFFSET ?');
    const size = limit + have.size + 1;
    for (let offset = 0; ; offset += size) {
      const rows = stmt.all(before.time, size, offset) as EventRow[];
      for (const event of this.parseRows(rows.filter((r) => !have.has(r.id)))) {
        if (events.length === limit) return { events, hasMore: true };
        events.push(event);
      }
      if (rows.length < size) return { events, hasMore: false };
    }
  }

  /** A row was saved, hidden or deleted (`type` unknown for the last two): fix the lists kept, then say so. */
  private written(id: string, type?: string): void {
    let was = false;
    for (const list of this.byType.values()) {
      const i = list.findIndex((e) => e.id === id);
      if (i === -1) continue;
      list.splice(i, 1);
      was = true;
    }
    const list = type ? this.byType.get(type) : undefined;
    if (list && !this.isHidden(id)) {
      const saved = this.getEventById(id);
      if (saved) {
        const at = list.findIndex((e) => Date.parse(e.timestamp) <= Date.parse(saved.timestamp));
        list.splice(at === -1 ? list.length : at, 0, saved);
      }
    }
    if (was || !type || MONEY_EVENT_TYPES.includes(type)) spendingChanged();
  }

  private forgetTypes(): void {
    this.byType.clear();
    spendingChanged();
  }

  /** Every event of one type, newest first. The list is the database's own: read it, never change it. */
  getEventsOfType(type: string): KillEvent[] {
    if (!this.isInitialized) return [];
    const kept = this.byType.get(type);
    if (kept) return kept;
    const rows = this.db.prepare(`
      SELECT * FROM events WHERE ${EVENT_TYPE} = ? AND hidden = 0 ORDER BY timestamp DESC
    `).all(type) as EventRow[];
    const list = rows.map((row) => this.parseEventRow(row));
    this.byType.set(type, list);
    return list;
  }

  /**
   * Search events using full-text search
   */
  searchEvents(searchQuery: string, limit = 25, offset = 0): EventSearchResult {
    return this.getEvents({ searchQuery, limit, offset });
  }

  /**
   * Get total event count
   */
  getEventCount(): number {
    if (!this.isInitialized) {
      return 0;
    }

    try {
      const result = this.getEventCountStmt.get() as { count: number };
      return result.count;
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to get event count:', error);
      return 0;
    }
  }

  /**
   * Delete an event by ID
   */
  deleteEvent(id: string): boolean {
    if (!this.isInitialized) {
      throw new Error('Database not initialized');
    }

    try {
      const result = this.deleteEventByIdStmt.run(id);
      if (result.changes > 0) {
        logger.debug(MODULE_NAME, `Deleted event: ${id}`);
        this.written(id);
        return true;
      }
      return false;
    } catch (error) {
      logger.error(MODULE_NAME, `Failed to delete event ${id}:`, error);
      return false;
    }
  }

  /** The stored events close enough to `event` to be the same moment, closest first. */
  getEventsNear(event: KillEvent): KillEvent[] {
    if (!this.isInitialized) return [];
    const at = new Date(event.timestamp).getTime();
    const rows = this.db.prepare(`
      SELECT * FROM events
      WHERE timestamp BETWEEN ? AND ? AND hidden = 0
      ORDER BY ABS(timestamp - ?) LIMIT 100
    `).all(at - MATCH_WINDOW_MS, at + MATCH_WINDOW_MS, at) as EventRow[];
    return this.parseRows(rows);
  }

  /** Takes a row folded into another out of the feed. Hidden, not deleted: the server may send its id again. */
  hideEvent(id: string): void {
    if (!this.isInitialized) return;
    this.db.prepare('UPDATE events SET hidden = 1 WHERE id = ?').run(id);
    this.written(id);
  }

  /** The stored event that is the same moment as `event` (see isSameMoment), closest in time first. */
  findSimilarEvent(event: KillEvent): KillEvent | null {
    if (!this.isInitialized) {
      return null;
    }

    try {
      const correlationId = event.eventData?.correlationId;
      if (typeof correlationId === 'string') {
        const byId = this.getEventById(correlationId);
        if (byId && !this.isHidden(correlationId)) return byId;
      }
      return this.getEventsNear(event).find((candidate) => isSameMoment(candidate, event)) ?? null;
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to find similar event:', error);
      return null;
    }
  }

  /**
   * Get database statistics
   */
  getStats(): { totalEvents: number; playerEvents: number; sources: Record<string, number>; oldestEvent: Date | null; newestEvent: Date | null } {
    if (!this.isInitialized) {
      return {
        totalEvents: 0,
        playerEvents: 0,
        sources: {},
        oldestEvent: null,
        newestEvent: null
      };
    }

    try {
      const totalEvents = this.getEventCount();
      
      const playerResult = this.db.prepare('SELECT COUNT(*) as count FROM events WHERE is_player_involved = 1 AND hidden = 0').get() as { count: number };
      const playerEvents = playerResult.count;

      const sourcesResult = this.db.prepare('SELECT source, COUNT(*) as count FROM events WHERE hidden = 0 GROUP BY source').all() as { source: string; count: number }[];
      const sources: Record<string, number> = {};
      sourcesResult.forEach(row => {
        sources[row.source] = row.count;
      });

      const timestampResult = this.db.prepare('SELECT MIN(timestamp) as oldest, MAX(timestamp) as newest FROM events WHERE hidden = 0').get() as { oldest: number | null; newest: number | null };
      
      return {
        totalEvents,
        playerEvents,
        sources,
        oldestEvent: timestampResult.oldest ? new Date(timestampResult.oldest) : null,
        newestEvent: timestampResult.newest ? new Date(timestampResult.newest) : null
      };
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to get database stats:', error);
      return {
        totalEvents: 0,
        playerEvents: 0,
        sources: {},
        oldestEvent: null,
        newestEvent: null
      };
    }
  }

  /**
   * Clear all events from database
   */
  clearAllEvents(): boolean {
    if (!this.isInitialized) {
      throw new Error('Database not initialized');
    }

    try {
      this.db.exec('DELETE FROM events');
      this.forgetTypes();
      logger.info(MODULE_NAME, 'Cleared all events from database');
      return true;
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to clear events:', error);
      return false;
    }
  }

  /**
   * Close database connection
   */
  close(): void {
    if (this.db) {
      try {
        this.db.close();
        logger.info(MODULE_NAME, 'Database connection closed');
      } catch (error) {
        logger.error(MODULE_NAME, 'Failed to close database:', error);
      }
    }
  }

  /**
   * Create a content-based fingerprint for duplicate detection
   */
  private createEventFingerprint(event: KillEvent): string {
    const sortedKillers = [...(event.killers || [])].sort().join('|');
    const sortedVictims = [...(event.victims || [])].sort().join('|');
    const timestampMinute = Math.floor(new Date(event.timestamp).getTime() / 60000);
    const location = event.location || 'unknown';
    const vehicle = event.vehicleModel || event.vehicleType || 'unknown';
    
    return `${sortedKillers}:${sortedVictims}:${timestampMinute}:${location}:${vehicle}:${event.deathType}`;
  }

  /**
   * Prepare search query for FTS
   */
  private prepareSearchQuery(query: string): string {
    // Escape special FTS characters and add wildcards
    const escaped = query.replace(/[:"*]/g, '');
    const terms = escaped.split(/\s+/).filter(term => term.length > 0);
    
    if (terms.length === 0) {
      return '""'; // Empty search
    }
    
    // Add wildcards for partial matching
    return terms.map(term => `"${term}"*`).join(' OR ');
  }

  /** One damaged row must not take the rows around it with it. */
  private parseRows(rows: EventRow[]): KillEvent[] {
    return rows.flatMap((row) => {
      try {
        const event = withoutPlaceholder(this.parseEventRow(row)); // entries saved before the rule
        return event ? [event] : [];
      } catch {
        return []; // logged by parseEventRow
      }
    });
  }

  /**
   * Parse database row into KillEvent
   */
  private parseEventRow(row: EventRow): KillEvent {
    try {
      const event = withItemName(JSON.parse(row.event_data) as KillEvent);
      
      // Ensure metadata exists and add database info
      if (!event.metadata) {
        event.metadata = {};
      }
      if (!event.metadata.source) {
        event.metadata.source = {
          server: row.source === 'server',
          local: row.source === 'local',
          external: row.source === 'server'
        };
      }
      
      return event;
    } catch (error) {
      logger.error(MODULE_NAME, `Failed to parse event data for ${row.id}:`, error);
      throw error;
    }
  }
}

// Singleton instance
let eventDatabase: EventDatabase | null = null;

/**
 * Get the singleton EventDatabase instance
 */
export function getEventDatabase(): EventDatabase {
  if (!eventDatabase) {
    eventDatabase = new EventDatabase();
  }
  return eventDatabase;
}

/**
 * Initialize the event database
 */
export async function initializeEventDatabase(): Promise<EventDatabase> {
  const db = getEventDatabase();
  await db.initialize();
  return db;
}