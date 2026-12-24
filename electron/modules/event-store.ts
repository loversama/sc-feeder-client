import { EventEmitter } from 'events';
import type { KillEvent } from '../../shared/types';
import { getEventDatabase, type EventDatabase, type EventQuery, type EventSearchResult } from './event-database';
import { getMainWindow } from './window-manager';
import { getCurrentUsername } from './log-parser';
import * as logger from './logger';
import { byTime, newestFirst, rowSignature } from '../../shared/feed-window';
import { aboutWreck, isCombatEvent, isSameMoment, justHappened, mergeSameMoment } from '../../shared/feed-events';

const MODULE_NAME = 'EventStore';


// Events emitted by the store
export interface EventStoreEvents {
  'events-updated': (events: KillEvent[]) => void;
  'event-added': (event: KillEvent) => void;
  'event-updated': (event: KillEvent) => void;
  'search-results': (results: EventSearchResult) => void;
  'stats-updated': (stats: EventStoreStats) => void;
}

export interface EventStoreStats {
  memoryEvents: number;
  databaseEvents: number;
  playerEvents: number;
  sources: Record<string, number>;
  oldestEvent: Date | null;
  newestEvent: Date | null;
}

export interface LoadMoreResult {
  events: KillEvent[];
  hasMore: boolean;
  totalLoaded: number;
}

/**
 * EventStore manages a multi-tier event storage system:
 * - Memory Cache: 25-50 most recent events for instant access
 * - Local Database: Up to 10,000 events persisted locally
 * - Server API: Unlimited events from server (future implementation)
 */
export class EventStore extends EventEmitter {
  private database: EventDatabase;
  private memoryCache: KillEvent[] = [];
  private isInitialized = false;
  private readonly MAX_MEMORY_EVENTS = 25;
  private _suppressRendererUpdates = false;

  setSuppressRendererUpdates(suppress: boolean): void {
    this._suppressRendererUpdates = suppress;
  }
  
  // Pagination state
  private currentOffset = 0;
  private lastQuery: EventQuery = {};
  private isLoadingMore = false;
  
  // Deduplication tracking
  private recentEventIds = new Set<string>();
  private readonly MAX_RECENT_IDS = 100;

  constructor() {
    super();
    this.database = getEventDatabase();
  }

  /**
   * Initialize the event store
   */
  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return;
    }

    try {
      logger.info(MODULE_NAME, 'Initializing EventStore...');

      // Initialize database
      logger.debug(MODULE_NAME, 'Initializing EventDatabase...');
      await this.database.initialize();
      logger.debug(MODULE_NAME, 'EventDatabase initialized successfully');

      // Load initial events into memory cache
      logger.debug(MODULE_NAME, 'Loading initial events into memory cache...');
      await this.loadInitialEvents();
      logger.debug(MODULE_NAME, `Loaded ${this.memoryCache.length} events into memory cache`);

      this.isInitialized = true;
      logger.info(MODULE_NAME, 'EventStore initialized successfully');

      // Emit initial events to UI
      this.emit('events-updated', this.memoryCache);
      this.emitStats();
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to initialize EventStore:', error);
      logger.error(MODULE_NAME, 'Error details:', {
        message: error instanceof Error ? error.message : 'Unknown error',
        stack: error instanceof Error ? error.stack : undefined,
        isInitialized: this.isInitialized,
        databaseInitialized: this.database ? 'instance exists' : 'no instance'
      });
      throw error;
    }
  }

  /** The event already held for this moment (memory first, then the database), if any. */
  findExisting(event: KillEvent): KillEvent | null {
    if (!this.isInitialized) return null;
    return (
      this.memoryCache.find((e) => e.id === event.id) ??
      (this.database.isHidden(event.id) ? null : this.database.getEventById(event.id)) ??
      this.memoryCache.find((e) => isSameMoment(e, event)) ??
      this.database.findSimilarEvent(event)
    );
  }

  /**
   * Add an event, or fold it into the row that already describes the same moment (the local parse and the
   * server's copy of it, in either order). The row keeps its id, so the feed updates it in place.
   */
  async addEvent(
    event: KillEvent,
    source: 'local' | 'server' | 'merged' = 'local',
    options: { silent?: boolean } = {},
  ): Promise<{ isNew: boolean; event: KillEvent }> {
    if (!this.isInitialized) {
      throw new Error('EventStore not initialized');
    }

    try {
      const incoming: KillEvent = {
        ...event,
        metadata: {
          ...(event.metadata ?? {}),
          source: event.metadata?.source ?? { server: source === 'server', local: source === 'local', external: source === 'server' },
        },
      };
      const existing = this.findExisting(incoming);
      if (!existing && this.database.isHidden(incoming.id)) {
        return { isNew: false, event: incoming }; // a row the upgrade took out of the feed, sent again
      }
      const isNew = !existing;
      // Read before the merge can touch it: a log read again or a repeated server copy often changes nothing.
      const before = existing ? rowSignature(existing) : '';
      const { event: targetEvent, gone } = this.foldSameWreck(existing ? mergeSameMoment(existing, incoming) : incoming);
      if (existing && existing.id !== incoming.id) {
        logger.info(MODULE_NAME, `Same moment: ${incoming.id} folded into ${existing.id}`);
      }

      // The player is involved when they are named in a kill / death, or when the activity is their own.
      const me = (getCurrentUsername() || '').toLowerCase();
      const isMe = (name: string | undefined) => !!me && name?.toLowerCase() === me;
      targetEvent.isPlayerInvolved = isCombatEvent(targetEvent)
        ? targetEvent.killers.some(isMe) || targetEvent.victims.some(isMe) || !!targetEvent.eventData?.aboard?.some((a) => isMe(a.name))
        : !!targetEvent.metadata?.source?.local || isMe(targetEvent.playerHandle);

      const cached = this.memoryCache.findIndex((e) => e.id === targetEvent.id);
      if (cached !== -1) this.memoryCache[cached] = targetEvent;
      else this.addToMemoryCache(targetEvent);

      const from = targetEvent.metadata!.source!;
      const dbSource = from.local && from.server ? 'both' : from.server ? 'server' : 'local';
      const saved = this.database.insertEvent(targetEvent, dbSource);
      if (!saved) logger.warn(MODULE_NAME, `Event ${targetEvent.id} is shown but could not be saved to the local history`);

      this.recentEventIds.add(targetEvent.id);
      if (this.recentEventIds.size > this.MAX_RECENT_IDS) {
        this.recentEventIds.delete(this.recentEventIds.values().next().value as string);
      }

      this.emit(isNew ? 'event-added' : 'event-updated', targetEvent);
      this.emit('events-updated', this.memoryCache);
      this.emitStats();

      // Send to renderer (skip during backup scanning)
      // Nothing to tell the feed when the row reads as it did (it would flash, or roll in while the feed is loading).
      if (!this._suppressRendererUpdates && (isNew || gone || rowSignature(targetEvent) !== before)) {
        this.sendEventToRenderer(targetEvent, source, isNew, isNew && !options.silent && justHappened(targetEvent));
      }

      return { isNew, event: targetEvent };
    } catch (error) {
      logger.error(MODULE_NAME, `Failed to add event ${event.id}:`, error);
      return { isNew: true, event };
    }
  }

  /**
   * An update can show that entries already saved are one destroyed ship (the owner's name comes seconds later).
   * They become one; the window drops the others by `mergedFrom`.
   */
  private foldSameWreck(event: KillEvent): { event: KillEvent; gone: boolean } {
    const done = new Set<string>();
    while (aboutWreck(event)) {
      const other = [...this.memoryCache, ...this.database.getEventsNear(event)].find(
        (e) => e.id !== event.id && !done.has(e.id) && aboutWreck(e) && isSameMoment(event, e),
      );
      if (!other) break;
      // the row the log finds again by its id stays
      const ownLine = (e: KillEvent) => e.id.startsWith('vd410_');
      const [keep, drop] = ownLine(other) && !ownLine(event) ? [other, event] : [event, other];
      event = mergeSameMoment(keep, drop);
      done.add(drop.id);
      this.database.hideEvent(drop.id);
      this.memoryCache = this.memoryCache.filter((e) => e.id !== drop.id);
      logger.info(MODULE_NAME, `Same wreck: ${drop.id} folded into ${keep.id}`);
    }
    return { event, gone: done.size > 0 };
  }

  /**
   * Get events with pagination support
   */
  async getEvents(query: EventQuery = {}): Promise<EventSearchResult> {
    if (!this.isInitialized) {
      throw new Error('EventStore not initialized');
    }

    try {
      const { limit = 25, offset = 0 } = query;

      // If requesting from the beginning and no special filters, use memory cache
      if (offset === 0 && !query.searchQuery && !query.playerOnly && !query.startDate && !query.endDate) {
        const total = this.database.getEventCount();
        const events = this.getRecentEvents(limit);
        return { events, total, hasMore: total > events.length };
      }

      // Use database for filtered queries or pagination beyond memory cache
      return this.database.getEvents(query);
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to get events:', error);
      return { events: [], total: 0, hasMore: false };
    }
  }

  /**
   * Load more events for infinite scroll
   */
  async loadMoreEvents(query: EventQuery = {}): Promise<LoadMoreResult> {
    if (!this.isInitialized || this.isLoadingMore) {
      return { events: [], hasMore: false, totalLoaded: this.memoryCache.length };
    }

    try {
      this.isLoadingMore = true;
      logger.debug(MODULE_NAME, 'Loading more events...');

      // An offset is a position in the whole history (adding the cache size to it skipped events).
      const offset = query.offset ?? this.memoryCache.length;
      
      const loadQuery: EventQuery = {
        ...query,
        offset,
        limit: query.limit || 25
      };

      const result = await this.database.getEvents(loadQuery);
      
      return {
        events: result.events,
        hasMore: result.hasMore,
        totalLoaded: this.memoryCache.length + result.events.length
      };
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to load more events:', error);
      return { events: [], hasMore: false, totalLoaded: this.memoryCache.length };
    } finally {
      this.isLoadingMore = false;
    }
  }

  /** The next older events for the feed (see EventDatabase.getEventsBefore). */
  getEventsBefore(before: { time: number; ids: string[] }, limit?: number): LoadMoreResult {
    const page = this.database.getEventsBefore(before, limit);
    return { ...page, totalLoaded: page.events.length };
  }

  /**
   * Search events using full-text search
   */
  async searchEvents(searchQuery: string, limit = 25, offset = 0): Promise<EventSearchResult> {
    if (!this.isInitialized) {
      throw new Error('EventStore not initialized');
    }

    try {
      logger.debug(MODULE_NAME, `Searching events: "${searchQuery}"`);
      
      const result = await this.database.searchEvents(searchQuery, limit, offset);
      
      this.emit('search-results', result);
      
      return result;
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to search events:', error);
      return { events: [], total: 0, hasMore: false };
    }
  }

  /**
   * Get an event by ID
   */
  getEventById(id: string): KillEvent | null {
    if (!this.isInitialized) {
      return null;
    }

    // Check memory cache first
    const memoryEvent = this.memoryCache.find(e => e.id === id);
    if (memoryEvent) {
      return memoryEvent;
    }

    // Fall back to database
    return this.database.getEventById(id);
  }

  /** The newest events by game time. (The memory cache is in processing order: a re-read log fills it with old ones.) */
  getRecentEvents(limit: number): KillEvent[] {
    const byId = new Map<string, KillEvent>();
    for (const e of this.isInitialized ? this.database.getEvents({ limit }).events : []) byId.set(e.id, e);
    for (const e of this.memoryCache) byId.set(e.id, e); // includes anything that could not be saved
    return newestFirst([...byId.values()]).slice(0, limit);
  }

  /**
   * Get current memory cache events (for immediate UI access)
   */
  getMemoryEvents(): KillEvent[] {
    return [...this.memoryCache];
  }

  /**
   * Get store statistics
   */
  getStats(): EventStoreStats {
    if (!this.isInitialized) {
      return {
        memoryEvents: 0,
        databaseEvents: 0,
        playerEvents: 0,
        sources: {},
        oldestEvent: null,
        newestEvent: null
      };
    }

    const dbStats = this.database.getStats();
    
    return {
      memoryEvents: this.memoryCache.length,
      databaseEvents: dbStats.totalEvents,
      playerEvents: dbStats.playerEvents,
      sources: dbStats.sources,
      oldestEvent: dbStats.oldestEvent,
      newestEvent: dbStats.newestEvent
    };
  }

  /**
   * Clear all events from store and database
   */
  async clearAllEvents(): Promise<void> {
    if (!this.isInitialized) {
      throw new Error('EventStore not initialized');
    }

    try {
      logger.info(MODULE_NAME, 'Clearing all events...');
      
      // Clear memory cache
      this.memoryCache = [];
      this.recentEventIds.clear();
      this.currentOffset = 0;
      
      // Clear database
      this.database.clearAllEvents();
      
      // Emit updates
      this.emit('events-updated', this.memoryCache);
      this.emitStats();
      
      // Send to renderer
      const win = getMainWindow();
      win?.webContents.send('kill-feed-event', null);
      
      logger.info(MODULE_NAME, 'All events cleared');
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to clear events:', error);
      throw error;
    }
  }

  /**
   * Close the event store
   */
  close(): void {
    if (this.database) {
      this.database.close();
    }
    this.removeAllListeners();
    logger.info(MODULE_NAME, 'EventStore closed');
  }

  /**
   * Load initial events from database into memory cache
   */
  private async loadInitialEvents(): Promise<void> {
    try {
      const result = await this.database.getEvents({ limit: this.MAX_MEMORY_EVENTS });
      this.memoryCache = result.events;
      
      // Populate recent IDs for duplicate detection
      this.recentEventIds.clear();
      this.memoryCache.forEach(event => this.recentEventIds.add(event.id));
      
      logger.info(MODULE_NAME, `Loaded ${this.memoryCache.length} events into memory cache`);
    } catch (error) {
      logger.error(MODULE_NAME, 'Failed to load initial events:', error);
      this.memoryCache = [];
    }
  }

  /**
   * Add event to memory cache with size management
   */
  private addToMemoryCache(event: KillEvent): void {
    // Newest first by when it happened: a late or re-read event goes to its own place, and the trim drops the oldest.
    const at = this.memoryCache.findIndex((e) => byTime(event, e) < 0);
    this.memoryCache.splice(at === -1 ? this.memoryCache.length : at, 0, event);
    
    // Trim if exceeds max size
    if (this.memoryCache.length > this.MAX_MEMORY_EVENTS) {
      this.memoryCache = this.memoryCache.slice(0, this.MAX_MEMORY_EVENTS);
    }
  }

  /** Send an event to the feed. `announce` = it just happened, so it may make its sound. */
  private sendEventToRenderer(event: KillEvent, source: 'local' | 'server' | 'merged', isNew: boolean, announce: boolean): void {
    const win = getMainWindow();
    if (win) {
      win.webContents.send('kill-feed-event', {
        event,
        source,
        isNew,
        announce
      });
    }
  }

  /**
   * Emit store statistics
   */
  private emitStats(): void {
    const stats = this.getStats();
    this.emit('stats-updated', stats);
  }
}

// Singleton instance
let eventStore: EventStore | null = null;

/**
 * Get the singleton EventStore instance
 */
export function getEventStore(): EventStore {
  if (!eventStore) {
    eventStore = new EventStore();
  }
  return eventStore;
}

/**
 * Initialize the event store
 */
export async function initializeEventStore(): Promise<EventStore> {
  const store = getEventStore();
  await store.initialize();
  return store;
}