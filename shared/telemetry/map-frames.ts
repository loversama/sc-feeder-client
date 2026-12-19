/**
 * The player's own position and jump for the website's Map page inside the app. Pure.
 * Format agreed with the website (utils/starmap/live.ts): v 1, the game's own state names.
 *
 * The game sends twenty frames a second. The page gets one when something changed: four a second during a
 * jump, else on a change of place or state, and one every five seconds to say "still there". How a jump
 * ended is judged by its last frame, so that one is always delivered, however short the jump.
 */
import type { DrivePhase, TripPlace } from './trip';

export type MapFrame = {
  v: 1;
  at: number;
  place: TripPlace[];
  quantum: { state: string; destination?: TripPlace; etaSeconds?: number; remainingM?: number } | null;
};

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

export class MapFrames {
  #sent: MapFrame | null = null;
  #held: MapFrame | null = null;

  /** Frames to send now, oldest first. */
  push(f: MapFrame): MapFrame[] {
    const last = this.#sent;
    if (last && this.#key(last) === this.#key(f)) {
      if (f.at - last.at < (f.quantum?.state === STATE_NAMES.travelling ? MOVING_MS : STILL_MS)) {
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
  #key = (f: MapFrame) => JSON.stringify([f.place.map((p) => p.id || p.name), f.quantum?.state, f.quantum?.destination?.id]);
}
