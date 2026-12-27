/**
 * Where the player is: their own /showlocation from the clipboard, carried on by telemetry. No Electron import.
 *
 * The clipboard is only looked at while the reading switch is on, the game runs and telemetry has been live for a
 * while. Text that is not exactly the game's coordinates line is dropped where it is read: never kept, logged or sent.
 * The clipboard is never written.
 */
import { carryOn, livePosition, startCarry, type Carry, type LivePosition, type Motion } from '../../../shared/location/carry';
import { parseShowLocation, type Vec } from '../../../shared/location/geo';

/** A reading is stamped when it is seen, and a second of turning is up to 700 m: look often. */
export const POLL_MS = 250;
/** Telemetry must have been live this long before the clipboard is looked at. */
export const SETTLE_MS = 20_000;

export type LocationDeps = {
  readClipboard(): string;
  enabled(): boolean;
  gameRunning(): boolean;
  streaming(): boolean;
  /** What telemetry says now; null when there is none. */
  motion(now: number): Motion | null;
  /** 'stanton', 'pyro', 'nyx' when telemetry says, else null. */
  system(now: number): string | null;
  now?(): number;
};

export class LocationService {
  #d: LocationDeps;
  #carry: Carry | null = null;
  #liveSince: number | null = null;
  /** The last coordinates line seen (nothing else is ever remembered), so one reading is taken once. */
  #line: Vec | null = null;
  /** False until the clipboard was looked at once since the gate opened: what lies there already is of unknown age. */
  #primed = false;
  #timer: NodeJS.Timeout | null = null;

  constructor(deps: LocationDeps) {
    this.#d = deps;
  }

  start(): void {
    if (!this.#timer) this.#timer = setInterval(() => this.tick(), POLL_MS);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    this.forget();
  }

  forget(): void {
    this.#carry = this.#line = null;
    this.#liveSince = null;
    this.#primed = false;
  }

  /** One step (public for tests). */
  tick(): void {
    const now = this.#d.now?.() ?? Date.now();
    // The game closed: nothing about where the player was stays.
    if (!this.#d.gameRunning()) return this.forget();
    const streaming = this.#d.streaming();
    if (!streaming) {
      this.#liveSince = null;
      this.#primed = false;
      return;
    }
    this.#liveSince ??= now;
    const motion = this.#d.motion(now);
    if (this.#carry && motion) this.#carry = carryOn(this.#carry, motion, now);
    if (!this.#d.enabled()) {
      this.#carry = this.#line = null;
      this.#primed = false;
      return;
    }
    if (now - this.#liveSince >= SETTLE_MS) this.#look(now);
  }

  #look(now: number): void {
    const p = parseShowLocation(this.#d.readClipboard());
    const first = !this.#primed;
    this.#primed = true;
    if (!p) return;
    const seen = this.#line;
    if (seen && seen.x === p.x && seen.y === p.y && seen.z === p.z) return;
    this.#line = p;
    if (!first) this.#carry = startCarry(p, now - POLL_MS / 2, this.#d.system(now));
  }

  position(): LivePosition | null {
    return livePosition(this.#carry, this.#d.now?.() ?? Date.now());
  }
}
