/**
 * Telemetry service: owns the TelemetryStream connection to the running game, keeps the merged
 * state, derives events, and uploads a throttled snapshot + events to VOIDLOG.GG.
 *
 * Electron-free on purpose (deps are injected) so it can be driven by a fake gRPC server in tests.
 */
import { PASSPHRASE_WAITING } from '../../../shared/telemetry/page-types';
import { EventEmitter } from 'node:events';
import { TelemetryClient, DEFAULT_TELEMETRY_ADDRESS, isPassphraseRejected, loadTelemetryRoot, type PassphraseProvider, type StreamHandle } from './telemetry-client';
import { decodeLocal } from './local-schema';
import { LocalTelemetry } from './local-telemetry';
import { MapFrames, type MapFrame } from '../../../shared/telemetry/map-frames';
import { TelemetryState, obj, vehicleLabel, vehicleRef, type TelemetryEvent, type Obj } from './telemetry-state';
import { ShipServiceDetector, type ShipService } from './ship-service';
import { serviceChanges, serviceTitle } from '../../../shared/ship-service-text';
import { ownVehicle } from './own-vehicle';
import type { LastShipStore } from './last-ship';
import { shipChannel } from './ship-channel';
import { gaugePct } from '../../../shared/telemetry/live-model';
import { missileLamp, type MissileLamp } from '../../../shared/telemetry/missile';
import { ownHealth } from '../medical-bed';
import type { LiveGear } from '../../../shared/telemetry/live-gear';
import type { Gone, Position } from '../location/position-sender';

export type TelemetryStatus =
  | 'disabled'
  /** no stream; trying to reach 127.0.0.1:2942 (game closed, telemetry off, or LIVE without the API) */
  | 'waiting_for_game'
  /** the game is running but refused the telemetry passphrase (missing, wrong or just regenerated) */
  | 'passphrase_needed'
  /** stream accepted but no frame yet (character not spawned) */
  | 'connected'
  /** frames arriving */
  | 'streaming';

/** Hints read from Game.log lines (independent of the gRPC connection). */
export type TelemetryLogHints = {
  cfgEnabled: boolean | null;
  serviceRegistered: boolean;
  serverAddress: string | null;
  componentInitialized: boolean;
  lastHintAt: string | null;
};

export type TelemetryUploadPayload =
  /** vehicleEntityId: the Game.log id of the vehicle the player is in, only when proven (own-vehicle.ts). */
  /** vehicleChannel: the voice channel of the ship the player sits in, '' = none (ship-channel.ts). Beside the snapshot, never in it. */
  | { kind: 'snapshot'; snapshot: Obj; capturedAt: string; fps: number; vehicleEntityId?: string; vehicleChannel?: string; gear?: LiveGear }
  | { kind: 'events'; events: TelemetryEvent[] }
  /** The player's place and quantum trip for the star map: only what MapFrame holds, never contract, CrimeStat or mode. */
  | { kind: 'map'; place: MapFrame['place']; quantum: MapFrame['quantum'] }
  /** The exact position from /showlocation and telemetry (location/position-sender.ts); null clears it. */
  | { kind: 'position'; position: Position | null; reason?: Gone };

export type TelemetryServiceOptions = {
  /** Did Game.log already explain this payment (purchase, transfer, claim, trade)? Then it is no ship service. */
  paymentExplained?: (amount: number, at: string) => boolean;
  address?: string;
  /** Upload hook (returns true when actually sent). Called only while sharing is enabled. */
  upload?: (payload: TelemetryUploadPayload) => boolean;
  /**
   * The player's place and quantum trip go to the server for the star map only while this says yes (they share
   * live telemetry with an org or party they chose) and isSharingEnabled() does. Off when absent.
   */
  shareMap?: () => boolean;
  isSharingEnabled?: () => boolean;
  includeBalance?: () => boolean;
  /** Worn and held items and injuries from Game.log, beside each snapshot. The server decides who sees them. */
  gear?: () => LiveGear | undefined;
  /** Client id for event ids (`tm_<clientId>_<type>_<ms>`). */
  clientId?: () => string;
  log?: (level: 'info' | 'warn' | 'debug', msg: string) => void;
  /** Current telemetry passphrase (read for every connection; never kept or logged here). */
  passphrase?: PassphraseProvider;
  /** The game has just refused the passphrase it was sent. */
  passphraseRefused?: () => void;
  /** The game has just taken it. */
  passphraseAccepted?: () => void;
  /** True when refusing has gone on: say what to do, and stop trying in a hurry. */
  passphraseStuck?: () => boolean;
  /** True while somebody is likely waiting (the game runs): then never more than `EAGER_MS` between two tries, for `EAGER_FOR_MS`. */
  eager?: () => boolean;
  /** A stamp of the game's settings files: when it changes while not connected, try at once. */
  gameFiles?: () => string;
  /** Override for tests */
  clientFactory?: (address: string) => Pick<TelemetryClient, 'openStream' | 'close'>;
  retryMs?: number[];
  silenceMs?: number;
  snapshotIntervalMs?: number;
  heartbeatMs?: number;
  eventFlushMs?: number;
  now?: () => number;
};

const MAX_RECENT_EVENTS = 100;
const MAX_SNAPSHOT_BYTES = 16 * 1024;
/** Feed-worthy events kept while the server is unreachable, re-sent on `resync()`. */
const MAX_RETAINED_FEED_EVENTS = 50;
const MAX_RETAINED_FEED_AGE_MS = 15 * 60_000;

/**
 * Snapshot fields that change every frame by tiny amounts. A change smaller than `step` does not by
 * itself trigger an upload; the latest value still goes out at least every `maxAgeMs` (and with any
 * other change). heart_rate alone produced ~4,300 changes per session.
 */
const JITTER_FIELDS: Array<{ path: string[]; step: number; maxAgeMs: number }> = [
  { path: ['actor', 'vitals', 'heart_rate'], step: 3, maxAgeMs: 5000 },
  { path: ['actor', 'vitals', 'hunger', 'current'], step: 1, maxAgeMs: 30_000 },
  { path: ['actor', 'vitals', 'thirst', 'current'], step: 1, maxAgeMs: 30_000 },
  { path: ['actor', 'vitals', 'body_temperature', 'current'], step: 0.3, maxAgeMs: 30_000 },
];

/** How long at most between two tries while the game runs, and for how long after the game started or its files changed. */
export const EAGER_MS = 1500;
export const EAGER_FOR_MS = 5 * 60_000;

const PASSPHRASE_STUCK =
  'Star Citizen keeps refusing the telemetry passphrase. In the game, open Options > Comms and make a new one; if user.cfg has a server.game.telemetry.passphrase line, remove it.';

export class TelemetryService extends EventEmitter {
  readonly state: TelemetryState;
  /** Fields that never leave this PC; read by the Telemetry page only. Nothing in this class passes them on. */
  readonly local = new LocalTelemetry();
  /** The ship you got out of (last-ship.ts), when the app keeps one. */
  lastShip: LastShipStore | null = null;
  #services = new ShipServiceDetector();
  status: TelemetryStatus = 'disabled';
  lastError: string | null = null;
  connectAttempts = 0;
  streamOpenedAt = 0;
  bytesReceived = 0;
  logHints: TelemetryLogHints = { cfgEnabled: null, serviceRegistered: false, serverAddress: null, componentInitialized: false, lastHintAt: null };
  recentEvents: Array<TelemetryEvent & { shared?: boolean }> = [];
  lastSharedSnapshot: { at: string; bytes: number; snapshot: Obj } | null = null;

  #opts: Required<Omit<TelemetryServiceOptions, 'upload' | 'clientFactory' | 'address' | 'clientId' | 'passphrase' | 'passphraseRefused' | 'passphraseAccepted' | 'gameFiles'>> & Pick<TelemetryServiceOptions, 'upload' | 'clientFactory' | 'passphrase' | 'passphraseRefused' | 'passphraseAccepted' | 'gameFiles'>;
  #address: string;
  #client: Pick<TelemetryClient, 'openStream' | 'close'> | null = null;
  #stream: StreamHandle | null = null;
  #retryTimer: NodeJS.Timeout | null = null;
  #eagerSince: number | null = null;
  #filesStamp: string | null = null;
  #ticks = 0;
  #tickTimer: NodeJS.Timeout | null = null;
  #uploadTimer: NodeJS.Timeout | null = null;
  #eventTimer: NodeJS.Timeout | null = null;
  #attempt = 0;
  #lastActivity = 0;
  #pendingEvents: TelemetryEvent[] = [];
  #retainedFeed: TelemetryEvent[] = [];
  /** Last uploaded value + time of each jitter field (by path). */
  #jitterSent = new Map<string, { value: number; at: number }>();
  #lastSnapshotJson = '';
  #lastSnapshotSentAt = 0;
  #missile: MissileLamp = null;
  #running = false;

  constructor(opts: TelemetryServiceOptions = {}) {
    super();
    this.state = new TelemetryState({ clientId: opts.clientId, armistice: (now) => !!this.local.snapshot(now).where?.armistice });
    this.#address = opts.address ?? DEFAULT_TELEMETRY_ADDRESS;
    this.#opts = {
      upload: opts.upload,
      clientFactory: opts.clientFactory,
      passphrase: opts.passphrase,
      passphraseRefused: opts.passphraseRefused,
      passphraseAccepted: opts.passphraseAccepted,
      passphraseStuck: opts.passphraseStuck ?? (() => false),
      eager: opts.eager ?? (() => false),
      gameFiles: opts.gameFiles,
      isSharingEnabled: opts.isSharingEnabled ?? (() => false),
      includeBalance: opts.includeBalance ?? (() => false),
      gear: opts.gear ?? (() => undefined),
      paymentExplained: opts.paymentExplained ?? (() => false),
      shareMap: opts.shareMap ?? (() => false),
      log: opts.log ?? (() => {}),
      retryMs: opts.retryMs ?? [1000, 2000, 5000, 10000],
      silenceMs: opts.silenceMs ?? 15000,
      snapshotIntervalMs: opts.snapshotIntervalMs ?? 1000,
      heartbeatMs: opts.heartbeatMs ?? 10000,
      eventFlushMs: opts.eventFlushMs ?? 250,
      now: opts.now ?? Date.now,
    };
  }

  get address(): string {
    return this.#address;
  }

  get running(): boolean {
    return this.#running;
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#attempt = 0;
    this.#setStatus('waiting_for_game');
    this.#open();
    this.#tickTimer = setInterval(() => this.#tick(), 500);
    this.#uploadTimer = setInterval(() => this.#uploadSnapshot(), this.#opts.snapshotIntervalMs);
    this.#eventTimer = setInterval(() => this.#flushEvents(), this.#opts.eventFlushMs);
  }

  stop(): void {
    this.#running = false;
    this.#stream?.cancel();
    this.#stream = null;
    for (const t of [this.#retryTimer]) if (t) clearTimeout(t);
    for (const t of [this.#tickTimer, this.#uploadTimer, this.#eventTimer]) if (t) clearInterval(t);
    this.#retryTimer = this.#tickTimer = this.#uploadTimer = this.#eventTimer = null;
    this.#client?.close();
    this.#client = null;
    this.#serviceDone(this.#services.end());
    this.state.reset();
    this.#setStatus('disabled');
  }

  /**
   * The server (re)accepted this client (fresh socket after a restart / redeploy / network drop):
   * push a full snapshot on the next upload tick and re-send the feed events that could not be
   * delivered meanwhile. Live-only events missed during the outage are not replayed.
   */
  resync(): void {
    this.#lastSnapshotJson = '';
    this.#lastSnapshotSentAt = 0;
    this.#jitterSent.clear();
    const cutoff = this.#opts.now() - MAX_RETAINED_FEED_AGE_MS;
    const retained = this.#retainedFeed.filter((e) => Date.parse(e.at) >= cutoff);
    this.#retainedFeed = [];
    if (retained.length) {
      this.#opts.log('info', `Re-sending ${retained.length} telemetry feed event(s) held while offline`);
      this.#pendingEvents.unshift(...retained);
    }
  }

  /** Feed events waiting for the server (for diagnostics / tests). */
  get retainedFeedEvents(): readonly TelemetryEvent[] {
    return this.#retainedFeed;
  }

  /** A new Game.log started: the hints read from the previous one no longer apply. */
  resetLogHints(): void {
    this.logHints = { cfgEnabled: null, serviceRegistered: false, serverAddress: null, componentInitialized: false, lastHintAt: null };
  }

  /** Reconnect now (e.g. Game.log says the telemetry server just came up). */
  kick(reason: string): void {
    if (!this.#running) return;
    if (this.status === 'streaming' || this.status === 'connected') return;
    this.#opts.log('info', `Telemetry reconnect requested: ${reason}`);
    if (this.#retryTimer) clearTimeout(this.#retryTimer);
    this.#retryTimer = null;
    this.#stream?.cancel();
    this.#stream = null;
    this.#attempt = 0;
    this.#open();
  }

  /**
   * Feed new Game.log content. Picks up the lines the game writes about its telemetry server:
   *   [User CFG ] server.game.telemetry.enabled=true
   *   <Register Service> Service 'sc.game.telemetry.v1.GameTelemetryService' registered
   *   <GameTelemetry> Local services server is running on 127.0.0.1:2942
   *   Initializing game telemetry component of local player
   */
  noteLogChunk(chunk: string): void {
    if (!chunk.includes('elemetry')) return; // cheap pre-filter (Telemetry / telemetry)
    let kicked = false;
    for (const line of chunk.split('\n')) {
      if (!line.includes('elemetry')) continue;
      const cfg = line.match(/server\.game\.telemetry\.enabled\s*=\s*(\w+)/i);
      if (cfg) this.logHints.cfgEnabled = /^(1|true)$/i.test(cfg[1]);
      if (/GameTelemetryService'?\s+registered/.test(line)) this.logHints.serviceRegistered = true;
      const addr = line.match(/Local services server is running on\s+([\d.]+:\d+)/);
      if (addr) {
        this.logHints.serverAddress = addr[1];
        if (addr[1] !== this.#address) {
          this.#opts.log('info', `Game reports telemetry server at ${addr[1]} (was ${this.#address})`);
          this.#address = addr[1];
          this.#client?.close();
          this.#client = null;
        }
        kicked = true;
      }
      if (/Initializing game telemetry component/i.test(line)) {
        this.logHints.componentInitialized = true;
        kicked = true;
      }
      this.logHints.lastHintAt = new Date(this.#opts.now()).toISOString();
    }
    if (kicked) this.kick('Game.log telemetry line');
  }

  // --- stream lifecycle ------------------------------------------------------

  #getClient(): Pick<TelemetryClient, 'openStream' | 'close'> {
    if (!this.#client) {
      this.#client = this.#opts.clientFactory ? this.#opts.clientFactory(this.#address) : new TelemetryClient(this.#address, loadTelemetryRoot(), this.#opts.passphrase);
    }
    return this.#client;
  }

  #open(): void {
    if (!this.#running) return;
    this.#retryTimer = null;
    this.connectAttempts++;
    this.#lastActivity = this.#opts.now();
    let client: Pick<TelemetryClient, 'openStream' | 'close'>;
    try {
      client = this.#getClient();
    } catch (err) {
      this.lastError = `schema/client: ${(err as Error).message}`;
      this.#opts.log('warn', `Telemetry client could not be created: ${this.lastError}`);
      this.#scheduleRetry();
      return;
    }
    const handle = client.openStream(
      (frame, bytes, raw) => {
        if (raw && handle === this.#stream) this.onRaw?.(raw, this.#opts.now());
        if (raw && handle === this.#stream) this.#readLocal(raw, obj(obj(obj(frame.vehicle).state).master_mode).mode === 'VEHICLE_MASTER_MODE_NAVIGATION');
        this.#onFrame(frame, bytes, handle);
      },
      (err) => this.#onEnd(err, handle),
    );
    this.#stream = handle;
  }

  /** Told after every frame while the app's Map page listens (own-map.ts). Not an event: nothing else may hook in. */
  onLocal: ((now: number) => void) | null = null;

  /** Each frame as it came, for the camera probe of test builds only (camera-probe.ts). */
  onRaw: ((raw: Uint8Array, now: number) => void) | null = null;

  /** Its own pacing (four a second during a jump, else on change), apart from the app's Map page. */
  #mapFrames = new MapFrames();
  #mapPausedUntil = 0;

  /** The server refused a map frame (switch off, not shared, an older server): try again in a while. */
  pauseMap(ms = 5 * 60_000): void {
    this.#mapPausedUntil = this.#opts.now() + ms;
    this.#mapFrames.reset();
  }

  #shareMap(now: number): void {
    if (!this.#opts.upload || !this.#opts.shareMap?.() || !this.#opts.isSharingEnabled() || now < this.#mapPausedUntil) return this.#mapFrames.reset();
    const frame = this.local.mapFrame(now);
    if (!frame) return;
    for (const f of this.#mapFrames.push(frame)) this.#opts.upload({ kind: 'map', place: f.place, quantum: f.quantum });
  }

  #readLocal(raw: Uint8Array, nav: boolean): void {
    try {
      const now = this.#opts.now();
      this.local.apply(decodeLocal(raw), now, { nav });
      this.onLocal?.(now);
      this.#shareMap(now);
    } catch {
      /* a frame we cannot read this way still goes through the normal path */
    }
  }

  #onFrame(frame: Obj, bytes: number, handle: StreamHandle): void {
    if (handle !== this.#stream) return;
    const now = this.#opts.now();
    this.#attempt = 0;
    this.#lastActivity = now;
    this.bytesReceived += bytes;
    if (this.status !== 'streaming') {
      this.streamOpenedAt = now;
      this.lastError = null;
      this.#setStatus('streaming');
    }
    const events = this.state.applyFrame(frame, now);
    ownVehicle.observe(now, this.#vehicleClass(now));
    this.#noteShip(now);
    // A missile flashes for about 2 s: its change does not wait for the next snapshot's turn.
    const missile = missileLamp(obj(obj(this.state.section('vehicle', now)?.state).annunciators).misl);
    if (missile !== this.#missile) {
      this.#missile = missile;
      this.#uploadSnapshot();
    }
    // The player's own health, for the medical bed hint (medical-bed.ts). A gauge with only a max reads 0.
    const health = frame?.actor?.vitals?.health;
    if (health && typeof health === 'object') ownHealth.record(now, gaugePct(health));
    for (const e of events) this.#recordEvent(e);
    this.#watchServices(events, now);
    this.emit('frame', frame);
  }

  #onEnd(err: Error | undefined, handle: StreamHandle): void {
    if (handle !== this.#stream) return;
    this.#stream = null;
    const rejected = isPassphraseRejected(err);
    if (rejected) this.#opts.passphraseRefused?.();
    if (err) {
      const msg = rejected ? (this.#opts.passphraseStuck() ? PASSPHRASE_STUCK : PASSPHRASE_WAITING) : err.message || String(err);
      // UNAVAILABLE / ECONNREFUSED is the normal "game not running" case: keep it quiet.
      if (msg !== this.lastError) this.#opts.log(/UNAVAILABLE|ECONNREFUSED|No connection established/i.test(msg) ? 'debug' : 'warn', `Telemetry stream ended: ${msg}`);
      this.lastError = msg;
    }
    if (this.status === 'streaming' || this.status === 'connected') {
      for (const e of this.state.end(this.#opts.now())) this.#recordEvent(e);
      this.#serviceDone(this.#services.end());
      this.state.reset();
    }
    this.#setStatus(rejected ? 'passphrase_needed' : 'waiting_for_game');
    this.#scheduleRetry();
  }

  #scheduleRetry(): void {
    if (!this.#running) return;
    const r = this.#opts.retryMs;
    const now = this.#opts.now();
    this.#eagerSince = this.#opts.eager() ? (this.#eagerSince ?? now) : null;
    const eager = this.#eagerSince !== null && now - this.#eagerSince < EAGER_FOR_MS && !this.#opts.passphraseStuck();
    const delay = Math.min(r[Math.min(this.#attempt, r.length - 1)], eager ? EAGER_MS : Infinity);
    this.#attempt++;
    this.#retryTimer = setTimeout(() => this.#open(), delay);
  }

  /** Every 2 s while not connected: the game has written its settings, so try at once. */
  #watchGameFiles(): void {
    if (!this.#opts.gameFiles || ++this.#ticks % 4 || this.status === 'streaming' || this.status === 'connected') return;
    const stamp = this.#opts.gameFiles();
    const changed = this.#filesStamp !== null && stamp !== this.#filesStamp;
    this.#filesStamp = stamp;
    if (!changed || !this.#retryTimer) return;
    this.#eagerSince = null;
    this.kick("the game's settings changed");
  }

  #tick(): void {
    this.#watchGameFiles();
    const now = this.#opts.now();
    if (this.#stream && now - this.#lastActivity >= this.#opts.silenceMs) {
      // Stream accepted but silent (opened before spawn, or game froze): restart it.
      this.#opts.log('debug', 'Telemetry stream silent, reopening');
      const s = this.#stream;
      this.#stream = null;
      s.cancel();
      // Also drop the gRPC channel: the game only notices a client leaving when the connection closes,
      // so cancelled streams on a reused connection pile up as "Client connected (total=N)" in the game.
      this.#client?.close();
      this.#client = null;
      if (this.status === 'streaming') this.#setStatus('connected');
      this.#scheduleRetry();
    }
    if (this.status === 'streaming') {
      const events = this.state.tick(now);
      for (const e of events) this.#recordEvent(e);
      this.#watchServices(events, now);
    }
  }

  #watchServices(events: TelemetryEvent[], now: number): void {
    this.#serviceDone(this.#services.read(this.state.serviceReading(now), now));
    for (const e of events) if (e.type === 'balance_changed' && Number(e.data?.delta) < 0) this.#services.paid(-Number(e.data!.delta), now);
  }

  /**
   * A visit to ship services ended. The event says what went up and never an amount: that goes out through
   * 'ship-service' to the wallet history on this PC only. A possible one (nothing visible rose) is local as a whole.
   */
  /** His answer on a possible ship service: noted on its event (the Timeline shows it); 'service-answered' tells the page. */
  answerService(id: string, answer: 'yes' | 'no' | null): void {
    for (const e of this.recentEvents) {
      if (e.type !== 'ship_service_possible' || e.data?.serviceId !== id) continue;
      if (answer) e.data.answer = answer;
      else delete e.data!.answer;
    }
    this.emit('service-answered', id);
  }

  #serviceDone(s: ShipService | null): void {
    if (!s) return;
    const payments = s.payments.filter((p) => !this.#opts.paymentExplained(p.amount, p.at));
    if (!payments.length) return;
    const sure = Object.keys(s.rose).length > 0;
    const name = vehicleLabel(s.ship.name, s.ship.className);
    const summary = sure ? `${serviceTitle(s.rose)}: ${serviceChanges(s.rose)}` : `Possible ship service: ${name}`;
    this.#recordEvent(this.state.makeEvent(sure ? 'ship_serviced' : 'ship_service_possible', Date.parse(s.at), summary, sure ? { rose: s.rose } : { localOnly: true, serviceId: s.at }, vehicleRef(s.ship.name, s.ship.className)));
    this.emit('ship-service', { ...s, payments });
  }

  #setStatus(s: TelemetryStatus): void {
    if (this.status === s) return;
    if (s === 'connected' || s === 'streaming') this.#opts.passphraseAccepted?.();
    const prev = this.status;
    this.status = s;
    this.emit('status', s, prev);
  }

  // --- events + upload ---------------------------------------------------------

  #recordEvent(e: TelemetryEvent): void {
    const entry = { ...e } as TelemetryEvent & { shared?: boolean };
    this.recentEvents.unshift(entry);
    if (this.recentEvents.length > MAX_RECENT_EVENTS) this.recentEvents.length = MAX_RECENT_EVENTS;
    if (!e.data?.localOnly) this.#pendingEvents.push(e);
    else entry.shared = false;
    this.emit('event', entry);
  }

  #flushEvents(): void {
    if (!this.#pendingEvents.length) return;
    const batch = this.#pendingEvents.splice(0, this.#pendingEvents.length);
    let sent = false;
    if (this.#opts.isSharingEnabled() && this.#opts.upload) {
      sent = this.#opts.upload({ kind: 'events', events: batch });
      if (!sent) {
        // Keep what belongs in the feed (deaths, landings, ...) until the server is back.
        this.#retainedFeed.push(...batch.filter((e) => e.feed));
        if (this.#retainedFeed.length > MAX_RETAINED_FEED_EVENTS) this.#retainedFeed.splice(0, this.#retainedFeed.length - MAX_RETAINED_FEED_EVENTS);
      }
    }
    for (const e of batch) {
      const rec = this.recentEvents.find((r) => r.id === e.id);
      if (rec) rec.shared = sent;
      this.emit('event-shared', e.id, sent);
    }
  }

  /**
   * The snapshot used for change detection: jitter fields that moved less than their step since the
   * last upload (and are younger than maxAgeMs) are replaced by the uploaded value.
   */
  #withoutJitter(snapshot: Obj, now: number): Obj {
    let out = snapshot;
    for (const f of JITTER_FIELDS) {
      const v = readPath(out, f.path);
      if (typeof v !== 'number') continue;
      const sent = this.#jitterSent.get(f.path.join('.'));
      if (!sent || Math.abs(v - sent.value) >= f.step || now - sent.at >= f.maxAgeMs) continue;
      out = writePath(out, f.path, sent.value);
    }
    return out;
  }

  #noteShip(now: number): void {
    // without the actor section it is not known whether the player is aboard
    if (!this.lastShip || !this.state.section('actor', now)) return;
    const cls = this.#vehicleClass(now);
    const place = this.local.snapshot(now).where?.path.slice(-1)[0]?.name ?? '';
    const entity = cls ? ownVehicle.id(cls, obj(this.state.section('actor', now)?.state).seat_name) : null;
    this.lastShip.observe(now, cls ? obj(this.state.section('vehicle', now)?.state) : undefined, place, entity);
  }

  /** The class of the vehicle the player sits in now ('' = none). */
  #vehicleClass(now: number): string {
    const v = obj(this.state.section('vehicle', now)?.state);
    return typeof v.class_name === 'string' ? v.class_name : '';
  }

  #uploadSnapshot(): void {
    if (this.status !== 'streaming' || !this.#opts.isSharingEnabled() || !this.#opts.upload) return;
    const now = this.#opts.now();
    const snapshot = this.state.buildSharedSnapshot({ includeBalance: this.#opts.includeBalance() }, now);
    if (!Object.keys(snapshot).length) return;
    const seat = obj(this.state.section('actor', now)?.state).seat_name;
    const vehicleEntityId = ownVehicle.id(this.#vehicleClass(now), seat);
    const vehicleChannel = shipChannel.channel(obj(this.state.section('vehicle', now)?.state).name, seat);
    // the server takes each snapshot as all of it, so every one carries the gear
    const gear = this.#opts.gear?.();
    // a vehicle id, a channel or gear that appears, changes or goes away is a change too
    const json = JSON.stringify(this.#withoutJitter(snapshot, now)) + (vehicleEntityId ?? '') + (vehicleChannel ?? '') + (gear ? JSON.stringify(gear) : '');
    const changed = json !== this.#lastSnapshotJson;
    if (!changed && now - this.#lastSnapshotSentAt < this.#opts.heartbeatMs) return;
    if (json.length > MAX_SNAPSHOT_BYTES) {
      this.#opts.log('warn', `Telemetry snapshot too large (${json.length} B), skipped`);
      return;
    }
    const ok = this.#opts.upload({ kind: 'snapshot', snapshot, capturedAt: new Date(now).toISOString(), fps: Math.round(this.state.fps() * 10) / 10, ...(vehicleEntityId ? { vehicleEntityId } : {}), ...(vehicleChannel !== undefined ? { vehicleChannel } : {}), ...(gear ? { gear } : {}) });
    if (ok) {
      this.#lastSnapshotJson = json;
      this.#lastSnapshotSentAt = now;
      for (const f of JITTER_FIELDS) {
        const v = readPath(snapshot, f.path);
        if (typeof v === 'number') {
          const key = f.path.join('.');
          const prev = this.#jitterSent.get(key);
          // keep the reference value unless it moved by a full step (or got old) — see #withoutJitter
          if (!prev || Math.abs(v - prev.value) >= f.step || now - prev.at >= f.maxAgeMs) this.#jitterSent.set(key, { value: v, at: now });
        }
      }
      this.lastSharedSnapshot = { at: new Date(now).toISOString(), bytes: json.length, snapshot };
    }
  }
}

function readPath(o: Obj, path: string[]): unknown {
  let cur: unknown = o;
  for (const k of path) cur = obj(cur)[k];
  if (typeof cur === 'string' && cur.trim() !== '' && Number.isFinite(Number(cur))) return Number(cur);
  return cur;
}

/** Copy-on-write set (the snapshot shares objects with the live state). */
function writePath(o: Obj, path: string[], value: unknown): Obj {
  const [k, ...rest] = path;
  return { ...o, [k]: rest.length ? writePath(obj(o[k]), rest, value) : value };
}
