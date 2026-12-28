/**
 * The player's own position and jump for the website's Map page inside the app. Pure.
 * Format agreed with the website (utils/starmap/live.ts): v 1, the game's own state names.
 *
 * The game sends twenty frames a second. The page gets one when something changed: four a second during a
 * jump, else on a change of place or state, and one every five seconds to say "still there". How a jump
 * ended is judged by its last frame, so that one is always delivered, however short the jump.
 */
import type { DrivePhase, TripPlace } from './trip';
import type { JumpLine } from '../location/jump-target';

/**
 * The player's own ship, in the units of the server's people[].live.vessel (0..100 whole numbers), so the map draws
 * him like anyone else. `facesKnown` false: the game sent no face array (draw a plain ring).
 */
export type MapShip = { className: string; name: string; hull: number | null; shields: number | null; faces: number[]; facesKnown: boolean };
/** The player on foot. `health` null = unknown (the game drops it while downed), never 0. */
export type MapFoot = { health: number | null; heartRate: number | null; downed: boolean; dead: boolean };

export type MapFrame = {
  v: 1;
  at: number;
  place: TripPlace[];
  quantum: { state: string; destination?: TripPlace; etaSeconds?: number; remainingM?: number } | null;
  /**
   * Only in the app, for its own Map page (own-map.ts): never uploaded (the star map upload sends place and quantum
   * only). At most one of them; neither when the game sends no fresh actor or ship.
   */
  ship?: MapShip;
  foot?: MapFoot;
  /**
   * The player's own exact position, the fields of the upload (position-sender.ts), its times by this PC's clock.
   * null: there is none (a jump, ended, not read yet). Only here, for the same page on the same PC.
   */
  exact?: MapOwnExact | null;
  /** Only for the app's own map too: where a short jump round a body seems to go (location/jump-target.ts). */
  jump?: JumpLine | null;
};
export type MapOwnExact = { at: string; fixAt: string; [field: string]: unknown };

export const STATE_NAMES: Record<DrivePhase, string> = {
  unknown: 'QUANTUM_TRAVEL_STATE_UNSPECIFIED',
  off: 'QUANTUM_TRAVEL_STATE_OFF',
  idle: 'QUANTUM_TRAVEL_STATE_IDLE',
  aligning: 'QUANTUM_TRAVEL_STATE_ALIGNING',
  travelling: 'QUANTUM_TRAVEL_STATE_TRAVELING',
  cooldown: 'QUANTUM_TRAVEL_STATE_COOLDOWN',
};

const MOVING_MS = 250;
const STILL_MS = 5000;
/** A ship or vitals change alone (shields recharging, heart rate) is sent at most this often. */
const SELF_MS = 1000;

export class MapFrames {
  #sent: MapFrame | null = null;
  #held: MapFrame | null = null;

  /** Frames to send now, oldest first. */
  push(f: MapFrame): MapFrame[] {
    const last = this.#sent;
    if (last && this.#key(last) === this.#key(f)) {
      const moving = f.quantum?.state === STATE_NAMES.travelling || this.#spot(last) !== this.#spot(f);
      const wait = moving ? MOVING_MS : this.#self(last) !== this.#self(f) ? SELF_MS : STILL_MS;
      if (f.at - last.at < wait) {
        this.#held = f;
        return [];
      }
      return this.#send(f);
    }
    const end = this.#held?.quantum?.state === STATE_NAMES.travelling ? [this.#held] : [];
    return [...end, ...this.#send(f)];
  }

  /** The page was away: the next frame is sent whatever it says. */
  reset(): void {
    this.#sent = this.#held = null;
  }

  #send(f: MapFrame): MapFrame[] {
    this.#sent = f;
    this.#held = null;
    return [f];
  }
  #key = (f: MapFrame) => JSON.stringify([f.place.map((p) => p.id || p.name), f.quantum?.state, f.quantum?.destination?.id, f.ship?.className ?? '', f.foot ? 1 : 0, f.foot?.downed, f.foot?.dead, f.jump?.to.map((t) => t.name), f.jump?.marker, f.jump?.near, !!f.exact]);
  /** The exact position without its time. */
  #spot = (f: MapFrame) => JSON.stringify(f.exact ? { ...f.exact, at: undefined } : null);
  #self = (f: MapFrame) => JSON.stringify([f.ship ?? null, f.foot ?? null]);
}
