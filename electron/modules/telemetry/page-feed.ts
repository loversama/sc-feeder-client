/**
 * Feeds the native Telemetry page straight from the local TelemetryService.
 *
 * The game sends ~20 frames a second and shares the PC with us, so:
 *  - at most one update per `intervalMs` (default 200 ms), and only when something changed;
 *  - nothing at all (not even a timer) while no window is showing the page;
 *  - events and trends are sent only when they changed.
 *
 * Pure (no Electron import): windows are plain `send` callbacks, so it is tested with plain Node.
 */
import type { LocalPageData, PageEvent, PageSetup, TelemetryPageFrame, TelemetryPageStatus, TrendSample } from '../../../shared/telemetry/page-types';
import { num, obj, type Obj } from './telemetry-state';
import { withBalanceCauses } from './log-moments';

/** Sections the page draws. An allowlist: a new section from the game never reaches a window by accident. */
const PAGE_SECTIONS = ['actor', 'vehicle', 'weapons'] as const;
const TREND_MS = 1000;
/** 15 minutes; sent whole, so the peaks and lows the page reads off it are exact. */
export const TREND_MAX = 900;
const TREND_SEND_MS = 5000;
/** Unchanged data is still re-sent this often while streaming, so the page can tell "quiet" from "stuck". */
const HEARTBEAT_MS = 2000;
/** A frame not confirmed for this long counts as lost: one more goes. */
export const UNSEEN_MS = 10_000;

/** The parts of TelemetryService the feed needs. */
export type FeedSource = {
  status: string;
  state: { section(name: string, now?: number, silentMs?: number): Obj | undefined; fps(): number; lastFrameAt: number };
  recentEvents: PageEvent[];
  local?: { snapshot(now: number): LocalPageData; events: PageEvent[]; eventsRev: number };
  lastShip?: { view(now: number): LocalPageData['lastShip'] } | null;
  /** The player's own Game.log moments (contracts, quantum, hangar ...), this PC only. Call `logChanged()` when it changes. */
  log?: { events: PageEvent[]; eventsRev: number };
  on(event: string, cb: (...args: any[]) => void): unknown;
  off(event: string, cb: (...args: any[]) => void): unknown;
};

export type PageFeedOptions = {
  source: FeedSource;
  channel?: () => string;
  setup?: () => PageSetup;
  intervalMs?: number;
  now?: () => number;
};

/** `confirms`: says when it has had a frame (seen()); until then nothing more is queued for it. */
type Subscriber = { send: (f: TelemetryPageFrame) => void; visible: boolean; eventsRev: string; trendAt: number; lastSentAt: number; confirms: boolean; unseen: boolean; owed: boolean };

export class TelemetryPageFeed {
  #o: Required<PageFeedOptions>;
  #subs = new Map<number, Subscriber>();
  #timer: NodeJS.Timeout | null = null;
  #trendTimer: NodeJS.Timeout | null = null;
  #dirty = true;
  #eventsRev = 1;
  #trend: TrendSample[] = [];
  #trendRev = 0;
  /** Updates sent (for the tests and the CPU measurement). */
  sent = 0;

  #onFrame = () => (this.#dirty = true);
  #onEvent = () => {
    this.#eventsRev++;
    this.#dirty = true;
  };
  #onStatus = (s: string) => {
    this.#dirty = true;
    this.#setSampling(s === 'streaming');
  };

  constructor(o: PageFeedOptions) {
    this.#o = {
      source: o.source,
      channel: o.channel ?? (() => ''),
      setup: o.setup ?? (() => ({ gameRunning: false, cfgEnabled: null, error: null })),
      intervalMs: o.intervalMs ?? 200,
      now: o.now ?? Date.now,
    };
    o.source.on('frame', this.#onFrame);
    o.source.on('event', this.#onEvent);
    o.source.on('service-answered', this.#onEvent);
    o.source.on('status', this.#onStatus);
    this.#setSampling(o.source.status === 'streaming');
  }

  get running(): boolean {
    return this.#timer !== null;
  }
  get trend(): readonly TrendSample[] {
    return this.#trend;
  }

  /** A window opened the page (or changed visibility). A visible one gets a full update at once. */
  subscribe(id: number, send: Subscriber['send'], visible: boolean, confirms = false): void {
    const cur = this.#subs.get(id);
    const sub: Subscriber = { send, visible, eventsRev: '', trendAt: 0, lastSentAt: 0, confirms, unseen: false, owed: false };
    this.#subs.set(id, sub);
    if (visible && !cur?.visible) this.#push(sub, this.#o.now());
    this.#sync();
  }

  /** The page has had the last frame. */
  seen(id: number): void {
    const s = this.#subs.get(id);
    if (s) s.unseen = false;
  }

  unsubscribe(id: number): void {
    this.#subs.delete(id);
    this.#sync();
  }

  /** The Game.log moments changed: the next update carries the events (no timer of its own). */
  logChanged(): void {
    this.#dirty = true;
  }

  /** Full current state (first paint of the page). */
  snapshot(): TelemetryPageFrame {
    const now = this.#o.now();
    return { ...this.#base(now), events: this.#events(), trend: this.#trend.slice() };
  }

  stop(): void {
    this.#o.source.off('frame', this.#onFrame);
    this.#o.source.off('event', this.#onEvent);
    this.#o.source.off('service-answered', this.#onEvent);
    this.#o.source.off('status', this.#onStatus);
    this.#subs.clear();
    this.#sync();
    this.#setSampling(false);
  }

  #sync(): void {
    const want = [...this.#subs.values()].some((s) => s.visible);
    if (want && !this.#timer) this.#timer = setInterval(() => this.#tick(), this.#o.intervalMs);
    if (!want && this.#timer) {
      clearInterval(this.#timer);
      this.#timer = null;
    }
  }

  #tick(): void {
    const now = this.#o.now();
    const dirty = this.#dirty;
    this.#dirty = false;
    for (const s of this.#subs.values()) {
      if (!s.visible) continue;
      // a page that is behind gets no queue: what changed meanwhile goes as one frame, made when it is ready
      if (s.unseen && now - s.lastSentAt < UNSEEN_MS) s.owed ||= dirty;
      else if (dirty || s.owed || now - s.lastSentAt >= HEARTBEAT_MS) this.#push(s, now);
    }
  }

  #push(s: Subscriber, now: number): void {
    const f: TelemetryPageFrame = this.#base(now);
    const rev = `${this.#eventsRev}/${this.#o.source.local?.eventsRev ?? 0}/${this.#o.source.log?.eventsRev ?? 0}`;
    if (s.eventsRev !== rev) {
      f.events = this.#events();
      s.eventsRev = rev;
    }
    if (!s.trendAt || (now - s.trendAt >= TREND_SEND_MS && this.#trendRev)) {
      f.trend = this.#trend.slice();
      s.trendAt = now;
    }
    s.lastSentAt = now;
    s.unseen = s.confirms;
    s.owed = false;
    this.sent++;
    s.send(f);
  }

  #base(now: number): TelemetryPageFrame {
    const src = this.#o.source;
    const snapshot: Obj = {};
    for (const name of PAGE_SECTIONS) {
      const v = src.state.section(name, now, Infinity); // kept through a silence: the page says how old
      if (v) snapshot[name] = v;
    }
    return {
      at: now,
      status: src.status as TelemetryPageStatus,
      channel: this.#o.channel(),
      fps: Math.round(src.state.fps() * 10) / 10,
      snapshot,
      local: src.status === 'streaming' && src.local ? { ...src.local.snapshot(now), lastShip: src.lastShip?.view(now) ?? null } : null,
      lastFrameAt: src.state.lastFrameAt,
      setup: this.#o.setup(),
    };
  }

  #events(): PageEvent[] {
    const mine = this.#o.source.local?.events ?? [];
    const log = this.#o.source.log?.events ?? [];
    const own = withBalanceCauses(this.#o.source.recentEvents, log);
    const all = mine.length || log.length ? [...own, ...mine, ...log].sort((a, b) => Date.parse(b.at) - Date.parse(a.at)) : own;
    return all.map(({ id, type, at, severity, summary, data, context, vehicle, category }) => ({ id, type, at, severity, summary, data, context, vehicle, category }));
  }

  // --- trends -----------------------------------------------------------------------------------

  #setSampling(on: boolean): void {
    if (on && !this.#trendTimer) this.#trendTimer = setInterval(() => this.sample(), TREND_MS);
    if (!on && this.#trendTimer) {
      clearInterval(this.#trendTimer);
      this.#trendTimer = null;
    }
  }

  /** One trend point (called every second while streaming; public for tests). */
  sample(now = this.#o.now()): void {
    const st = this.#o.source.state;
    const actor = st.section('actor', now);
    const v = obj(st.section('vehicle', now)?.state);
    if (!actor && !v.class_name) return;
    const ins = obj(obj(v.flight).instruments);
    const inShip = !!v.flight;
    const pct = (x: unknown) => (x === undefined ? null : Math.round(num(x) * 1000) / 10);
    const health = obj(obj(actor?.vitals).health);
    const alt = num(ins.radar_altitude) || num(ins.altitude);
    this.#trend.push([
      Math.round(now / 1000),
      inShip ? Math.round(num(ins.speed) * 10) / 10 : null,
      inShip ? pct(v.health ?? 0) : null,
      v.shields ? pct(obj(v.shields).level ?? 0) : null,
      num(health.max) > 0 && health.current !== undefined ? Math.round((num(health.current) / num(health.max)) * 100) : null,
      num(obj(actor?.vitals).heart_rate) ? Math.round(num(obj(actor?.vitals).heart_rate)) : null,
      // a height kept from before a silence is no height now
      inShip && alt > 0 && alt < 1e9 && now - st.lastFrameAt < 2000 ? Math.round(alt * 10) / 10 : null,
    ]);
    if (this.#trend.length > TREND_MAX) this.#trend.splice(0, this.#trend.length - TREND_MAX);
    this.#trendRev++;
  }
}
