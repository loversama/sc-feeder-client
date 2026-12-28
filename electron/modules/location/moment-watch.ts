/**
 * Turns what telemetry and the log say into the two private map markers: own death, and the ship left behind.
 * No Electron import.
 */
import { momentOf, type Moment, type MomentFacts } from '../../../shared/location/moments';
import { ShipWatch, type MarkStore } from '../../../shared/location/ship-moments';
import type { Motion } from '../../../shared/location/carry';

export type MomentDeps = {
  /** Telemetry live, the game running and telemetry shared. */
  wanted(): boolean;
  /** Where the player is now, as carried. */
  facts(now: number): MomentFacts;
  motion(now: number): Pick<Motion, 'aboard' | 'quantum' | 'landed' | 'speed'> | null;
  /** The class of the ship whose seat the player is in. */
  ship(now: number): string | null;
  send(moment: Moment): void;
  store: MarkStore;
  now?(): number;
};

export type MomentEvent = { type: string; at: string; vehicle?: { className?: string | null } | null; data?: { className?: string | null } };

export class MomentWatch {
  #d: MomentDeps;
  #ship: ShipWatch;

  constructor(deps: MomentDeps) {
    this.#d = deps;
    this.#ship = new ShipWatch(deps.store);
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  #send(moment: Moment | null): void {
    if (moment && this.#d.wanted()) this.#d.send(moment);
  }

  event(event: MomentEvent): void {
    if (!this.#d.wanted()) return;
    const now = this.#now();
    const name = event.vehicle?.className ?? event.data?.className ?? '';
    if (event.type === 'player_dead') this.#send(momentOf({ type: event.type, at: event.at }, this.#d.facts(now)));
    else if (event.type === 'vehicle_exited') this.#ship.left(Date.parse(event.at));
    else if (event.type === 'vehicle_entered') this.#send(this.#ship.entered(name, now));
  }

  /** The log says the player's own ship is gone. */
  shipLost(name: string): void {
    if (this.#d.wanted()) this.#send(this.#ship.destroyed(name, this.#now()));
  }

  /** How the ship is while the player sits in it; and whether they have now been out of it long enough. */
  tick(): void {
    // the game closed, telemetry gone: what was about to happen is not known to have happened
    if (!this.#d.wanted()) return this.#ship.clear();
    const now = this.#now();
    const m = this.#d.motion(now);
    const name = this.#d.ship(now);
    if (m?.aboard && name) this.#send(this.#ship.seated(name, !m.quantum && (m.landed || (m.speed != null && m.speed < 1)), this.#d.facts(now)));
    this.#send(this.#ship.tick(now));
  }
}
