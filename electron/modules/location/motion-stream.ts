/**
 * The live stream beside the 1/s position: on the game's frames, while moving, the newest position at once. An old one
 * is thrown away, never queued. The server says at sign-in how many a second it takes. No Electron import.
 */
import { buildShip } from '../../../shared/telemetry/live-model';
import type { Position } from './position-sender';

/** What a follower sees change on the own ship, percent. Absent = the game does not say. */
export type ShipNow = { shield?: number; hull?: number; landed?: boolean };

/** From the telemetry's vehicle section, by the same mapping as the live boards; null = not in a ship. */
export function shipNow(vehicle: Record<string, any> | null | undefined): ShipNow | null {
  if (!vehicle || !Object.keys(vehicle).length) return null;
  const s = buildShip(vehicle, undefined);
  const now: ShipNow = {
    ...(typeof s.shields === 'number' ? { shield: s.shields } : {}),
    ...(typeof s.hull === 'number' ? { hull: s.hull } : {}),
    // the game leaves a false out: a ship that reports its flight at all and says nothing is flying
    ...(vehicle.flight ? { landed: vehicle.flight.state?.is_landed === true || vehicle.flight.state?.is_landed === 'true' } : {}),
  };
  return Object.keys(now).length ? now : null;
}

export type MotionLink = {
  /** How many a second the server takes now; 0 = none (old server, switched off, not signed in, offline). */
  perSecond(): number;
  /** Which connection this is: a refusal holds until the next one. */
  connection(): number;
  /** Sent now or not at all. */
  send(message: { n: number; at: string; position: Position }, onRefused: (error: string) => void): boolean;
  /** Whether it also takes the ship's shields, hull and landing as they change. */
  takesShip(): boolean;
  sendShip(ship: ShipNow, onRefused: (error: string) => void): boolean;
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
  #ship = '';
  #shipAt = 0;
  #shipRefused: number | null = null;

  constructor(private readonly d: {
    link: MotionLink;
    /** The position to send, or null: none, or not shared. */
    position(): Position | null;
    /** The own ship's state to send, or null: none, or not shared. */
    ship?(): ShipNow | null;
    log(line: string): void;
    now?(): number;
  }) {}

  /** Shields, hull, landing: the moment they change, moving or not. */
  #shipFrame(now: number): void {
    const connection = this.d.link.connection();
    const ship = this.d.link.takesShip() && this.#shipRefused !== connection ? this.d.ship?.() : null;
    if (!ship) return void (this.#ship = '');
    const body = `${connection} ${JSON.stringify(ship)}`;
    if (body === this.#ship || now - this.#shipAt < 1000 / this.d.link.perSecond() - EARLY_MS) return;
    const sent = this.d.link.sendShip(ship, (error) => {
      if (error !== 'rate limited' && error !== 'invalid') this.#shipRefused = connection;
    });
    if (!sent) return;
    this.#ship = body;
    this.#shipAt = now;
  }

  frame(): void {
    this.#shipFrame(this.d.now?.() ?? Date.now());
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
    const sent = this.d.link.send({ n: this.#n + 1, at: new Date(now).toISOString(), position }, (error) => {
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
  ship?: () => ShipNow | null,
): void {
  const stream = new MotionStream({ link, position, ship, log });
  frames?.on('frame', () => stream.frame());
}
