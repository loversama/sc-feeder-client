/**
 * The live stream beside the 1/s position: on the game's frames, while moving, the newest position at once. An old one
 * is thrown away, never queued. The server says at sign-in how many a second it takes. No Electron import.
 */
import { buildShip } from '../../../shared/telemetry/live-model';
import type { JumpLine } from '../../../shared/location/jump-target';
import type { Position } from './position-sender';

/** The version of the 'motion' and 'now' messages. A later field is simply added: who does not know it ignores it. */
export const NOW_VERSION = 1;

/**
 * What changes on others' maps the moment it happens, the whole of it every time. Absent = not said (not known, or not
 * shared); ship: null = not in a ship; jump: null = not jumping.
 */
export type LiveNow = {
  ship?: { cls: string; shield?: number; hull?: number; landed?: boolean; gear?: string; boost?: number; boosting?: boolean; mode?: string } | null;
  state?: 'ok' | 'downed' | 'dead';
  jump?: {
    stage: string; left?: number; progress?: number; body?: string; marker?: boolean; near?: boolean;
    from?: { lat: number; lon: number; height: number };
    to?: Array<{ name: string; lat: number; lon: number; height: number; strength?: number }>;
  } | null;
};

export type NowFacts = {
  /** Live telemetry is shared: ship and down or dead. */
  telemetry: boolean;
  /** The position is shared: the jump and where it goes. */
  position: boolean;
  /** The telemetry's vehicle section, when in a ship. */
  vehicle: Record<string, any> | null | undefined;
  foot: { downed: boolean; dead: boolean } | null | undefined;
  trip: { stage: string; distance: number | null; progress: number | null } | null | undefined;
  line: JumpLine | null;
};

const step = (v: number, by: number) => Math.round(v / by) * by;
const spot = (p: { lat: number; lon: number; height: number }) => ({ lat: Math.round(p.lat * 1e4) / 1e4, lon: Math.round(p.lon * 1e4) / 1e4, height: Math.round(p.height) });

/** By the same mapping as the live boards. Values that run on by themselves are stepped, so they do not fill the line. */
export function liveNow(f: NowFacts): LiveNow | null {
  const out: LiveNow = {};
  if (f.telemetry) {
    if (f.vehicle && Object.keys(f.vehicle).length) {
      const s = buildShip(f.vehicle, undefined);
      out.ship = {
        cls: s.className.slice(0, 64),
        ...(typeof s.shields === 'number' ? { shield: s.shields } : {}),
        ...(typeof s.hull === 'number' ? { hull: s.hull } : {}),
        // the game leaves a false out: a ship that reports its flight at all and says nothing is flying
        ...(f.vehicle.flight ? { landed: s.landed } : {}),
        ...(s.gear ? { gear: s.gear } : {}),
        ...(s.boost !== null && s.boost !== undefined ? { boost: step(s.boost, 5) } : {}),
        ...(s.boosting ? { boosting: true } : {}),
        ...(s.mode ? { mode: s.mode } : {}),
      };
    } else if (f.foot) {
      out.ship = null;
      out.state = f.foot.dead ? 'dead' : f.foot.downed ? 'downed' : 'ok';
    }
  }
  if (f.position) {
    const jumping = f.trip?.stage === 'travelling';
    const line = jumping ? f.line : null;
    out.jump = jumping
      ? {
          stage: f.trip!.stage,
          ...(f.trip!.distance !== null ? { left: step(f.trip!.distance, 10_000) } : {}),
          ...(f.trip!.progress !== null ? { progress: Math.round(f.trip!.progress * 20) / 20 } : {}),
          ...(line
            ? {
                body: line.bodyId, marker: line.marker, near: line.near, from: spot(line.from),
                to: line.to.slice(0, 2).map((t) => ({ name: t.name.slice(0, 80), ...spot(t), ...('strength' in t ? { strength: (t as { strength?: number }).strength } : {}) })),
              }
            : {}),
        }
      : null;
  }
  return Object.keys(out).length ? out : null;
}

export type MotionLink = {
  /** How many a second the server takes now; 0 = none (old server, switched off, not signed in, offline). */
  perSecond(): number;
  /** Which connection this is: a refusal holds until the next one. */
  connection(): number;
  /** Sent now or not at all. */
  send(message: { v: number; n: number; at: string; position: Position }, onRefused: (error: string) => void): boolean;
  /**
   * Which parts of what changes at once ('now') it takes, each switched on by itself: `ship` (with down or dead) and
   * `jump`.
   */
  takes(): { ship: boolean; jump: boolean };
  /** Sent while connected and not thrown away for a slow line: the last value has to arrive. */
  sendNow(message: { v: number } & LiveNow, onRefused: (error: string) => void): boolean;
};

/** Slower than this and not climbing is standing still: the 1/s position says it. */
const MOVING_MS = 1;
/** Frames come unevenly: one this much early still counts. */
const EARLY_MS = 30;

export class MotionStream {
  #n = 0;
  #at = 0;
  #body = '';
  #moving = false;
  #on = false;
  #refused: number | null = null;
  #said = '';
  #saidAt = 0;
  #saidRefused: number | null = null;
  #later: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly d: {
    link: MotionLink;
    /** The position to send, or null: none, or not shared. */
    position(): Position | null;
    /** What is so right now, or null: nothing, or nothing shared. */
    state?(): LiveNow | null;
    log(line: string): void;
    now?(): number;
  }) {}

  /** The ship, down or dead, the jump: the first change at once, then at most as often as movements. */
  #tell(now: number): void {
    const connection = this.d.link.connection();
    const takes = this.d.link.takes();
    const all = (takes.ship || takes.jump) && this.#saidRefused !== connection ? this.d.state?.() : null;
    const state: LiveNow = {
      ...(takes.ship && all && all.ship !== undefined ? { ship: all.ship } : {}),
      ...(takes.ship && all?.state ? { state: all.state } : {}),
      ...(takes.jump && all && all.jump !== undefined ? { jump: all.jump } : {}),
    };
    if (!Object.keys(state).length) return void (this.#said = '');
    const body = `${connection} ${JSON.stringify(state)}`;
    if (body === this.#said) return;
    const wait = this.#saidAt + 1000 / this.d.link.perSecond() - EARLY_MS - now;
    if (wait > 0) {
      // the game may fall silent before the next frame: the last value must still go
      this.#later ??= setTimeout(() => ((this.#later = null), this.#tell(this.d.now?.() ?? Date.now())), wait);
      this.#later.unref?.();
      return;
    }
    // before sending: an answer of "too many" takes it back, so that it is said again
    this.#said = body;
    const sent = this.d.link.sendNow({ v: NOW_VERSION, ...state }, (error) => {
      if (error === 'rate limited') this.#said = '';
      else if (error !== 'invalid') this.#saidRefused = connection;
    });
    if (!sent) return void (this.#said = '');
    this.#saidAt = now;
  }

  frame(): void {
    this.#tell(this.d.now?.() ?? Date.now());
    const now = this.d.now?.() ?? Date.now();
    const rate = this.d.link.perSecond();
    if (rate <= 0 || this.#refused === this.d.link.connection()) return this.#stop(rate <= 0 ? 'the server takes none' : 'the server refused');
    const position = this.d.position();
    if (!position) return this.#stop('no position to share');
    const moving = (position.speed ?? 0) >= MOVING_MS || Math.abs(position.climb ?? 0) >= MOVING_MS;
    // one more after the last movement, so that nobody carries the old speed on
    if (!moving && !this.#moving) return;
    if (now - this.#at < 1000 / rate - EARLY_MS) return;
    const { at: _at, ...content } = position;
    const body = JSON.stringify(content);
    if (body === this.#body) return;
    const connection = this.d.link.connection();
    const sent = this.d.link.send({ v: NOW_VERSION, n: this.#n + 1, at: new Date(now).toISOString(), position }, (error) => {
      // too many at once passes by itself
      if (error !== 'rate limited' && error !== 'invalid') this.#refused = connection;
    });
    if (!sent) return;
    this.#n++;
    this.#at = now;
    this.#body = body;
    this.#moving = moving;
    if (!this.#on) this.d.log(`live position stream: started, up to ${rate} a second`);
    this.#on = true;
  }

  #stop(why: string): void {
    this.#body = '';
    this.#moving = false;
    if (this.#on) this.d.log(`live position stream: stopped, ${why}`);
    this.#on = false;
  }
}

/** Follows the game's frames. */
export function startMotionStream(
  frames: { on(event: 'frame', listener: () => void): unknown } | null | undefined,
  position: () => Position | null,
  link: MotionLink,
  log: (line: string) => void,
  state?: () => LiveNow | null,
): void {
  const stream = new MotionStream({ link, position, state, log });
  frames?.on('frame', () => stream.frame());
}
