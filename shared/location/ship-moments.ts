/**
 * When is a ship "left"? It stood (landed, docked, not moving) as the player got up, and they stayed off the seat for a
 * minute. Telemetry only says whether a ship is reported, and it stops soon after getting up, also inside a big ship in
 * flight: so what counts is how the ship was while the player still sat. Pure.
 */
import { momentOf, type Moment, type MomentFacts } from './moments';

export const AWAY_MS = 60_000;
/** The marker itself is gone after a day. */
const MARK_MS = 24 * 3_600_000;

/** The one ship whose marker is out: kept across a restart of the app (its class and when, no position). */
export type Mark = { ship: string; at: number };
export type MarkStore = { load(): Mark | null; save(mark: Mark | null): void };

/** The same ship, whether or not its name carries the game's own number. */
const key = (className: string) => className.toLowerCase().replace(/_\d{6,}$/, '');

export class ShipWatch {
  /** The last look while in a seat. */
  #seat: { ship: string; standing: boolean; facts: MomentFacts } | null = null;
  #pending: { at: number; ship: string; facts: MomentFacts } | null = null;
  #marked: Mark | null;
  #store: MarkStore | null;

  constructor(store: MarkStore | null = null) {
    this.#store = store;
    this.#marked = store?.load() ?? null;
  }

  /** In a seat. Sitting in the marked ship takes its marker away, also when the app did not see the player get in. */
  seated(ship: string, standing: boolean, facts: MomentFacts): Moment | null {
    this.#seat = { ship, standing, facts };
    return this.#pending && key(this.#pending.ship) === key(ship) ? null : this.#gone(ship, facts.now);
  }

  /** Got up (`at`: when, by telemetry). */
  left(at: number): void {
    const seat = this.#seat;
    this.#seat = null;
    if (seat?.standing) this.#pending = { at, ship: seat.ship, facts: seat.facts };
  }

  /** In a seat again. */
  entered(ship: string, now: number): Moment | null {
    if (this.#pending && key(this.#pending.ship) === key(ship)) this.#pending = null;
    return this.#gone(ship, now);
  }

  destroyed(ship: string, now: number): Moment | null {
    if (this.#seat && key(this.#seat.ship) === key(ship)) this.#seat = null;
    return this.entered(ship, now);
  }

  tick(now: number): Moment | null {
    const p = this.#pending;
    if (!p || now - p.at < AWAY_MS) return null;
    this.#pending = null;
    const moment = momentOf({ type: 'vehicle_exited', at: new Date(p.at).toISOString(), vehicle: { className: p.ship } }, { ...p.facts, now });
    if (moment) this.#mark({ ship: p.ship, at: p.at });
    return moment;
  }

  /** The game closed: nothing that was waiting is true any more. A marker that is out stays out. */
  clear(): void {
    this.#seat = this.#pending = null;
  }

  #mark(mark: Mark | null): void {
    this.#marked = mark;
    this.#store?.save(mark);
  }

  #gone(ship: string, now: number): Moment | null {
    const m = this.#marked;
    if (!m || key(m.ship) !== key(ship)) return null;
    this.#mark(null);
    if (now - m.at >= MARK_MS) return null;
    return momentOf({ type: 'vehicle_entered', at: new Date(now).toISOString() }, { ...EMPTY, now });
  }
}

const EMPTY: MomentFacts = { now: 0, position: null, point: null, site: null, system: null };
