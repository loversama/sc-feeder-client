/**
 * Ship services (repair, refuel, restock) from the game's telemetry. Game.log has no line for them.
 *
 * The rule: money left the wallet while the player sat in a landed ship AND fuel, hull or countermeasures of that
 * same ship went up around the same time. Money without a visible rise is only "possible" (the game sends no
 * missile or gun ammo counts, so a missile-only restock looks like that). A rise without money is no service.
 *
 * What the game's data does (recordings of 5.0.205, December 2026):
 *  - Fuel is not sent while the ship's systems are off: it can first appear after the payment (35 s in one case).
 *    So a reading is compared with the last one from the SAME SEAT, also when that was before a gap.
 *  - The seat name ends in an entity id. A claimed or other ship has another id, so a full tank there is no refuel.
 *  - Counts settle within about a second of sitting down (30 decoys, then 120): the first readings are ignored.
 *
 * Pure (no Electron, no clock of its own). Amounts stay on this PC: see TelemetryService and wallet-history.
 */

/**
 * Measured on one real refuel (5.0.205): each fuel jumped in a single step, 4.0 s and 0.8 s after its own payment,
 * the two payments 4 s apart. A paid repair and a decoy restock have not been recorded yet.
 */
export const SERVICE_TIMING = {
  /** A value counts once it has been present this long after sitting down (or after it was missing). */
  settleMs: 3000,
  /** A rise this long before a payment still belongs to it. */
  riseBeforeMs: 10_000,
  /** A rise this long after a payment still belongs to it. */
  riseAfterMs: 15_000,
  /** The same for a value the game was not sending at the payment (systems off): it shows when they come on. */
  lateMs: 180_000,
  /** Steps (repair, refuel, restock) closer together than this are one visit; it also ends the visit. */
  joinMs: 180_000,
  /** In the air this long: the visit is over (is_landed flickers on the pad). */
  airborneMs: 5000,
};

export const SERVICE_METRICS = ['hydrogen', 'quantum', 'hull', 'decoy', 'noise'] as const;
export type ServiceMetric = (typeof SERVICE_METRICS)[number];
/** Smallest rise that counts: fuel and hull are 0..1, countermeasures whole rounds. */
const MIN_RISE: Record<ServiceMetric, number> = { hydrogen: 0.01, quantum: 0.01, hull: 0.01, decoy: 1, noise: 1 };

export type ServiceRise = { from: number; to: number };
export type ServiceReading = {
  /** Seat name with its entity id; '' when not seated in a ship. */
  seat: string;
  ship: { name: string; className: string };
  landed: boolean;
  /** Missing = the game did not send it (unknown, never 0). */
  values: Partial<Record<ServiceMetric, number>>;
};
export type ShipService = {
  at: string;
  ship: { name: string; className: string };
  /** What went up. Empty: money left but nothing visible rose ("possible"). */
  rose: Partial<Record<ServiceMetric, ServiceRise>>;
  /** The wallet changes of the visit (positive amounts). */
  payments: Array<{ at: string; amount: number }>;
};

type Seen = { value: number };
/** `start` / `at`: first and last step up. `since`: from when the value was being sent. */
type OpenRise = ServiceRise & { start: number; at: number; since: number };
type Visit = { seat: string; ship: ShipService['ship']; payments: Array<{ at: number; amount: number }>; lastAt: number };

const MAX_SEATS = 50;

export class ShipServiceDetector {
  #t: typeof SERVICE_TIMING;
  /** Last settled values per seat, kept when the player gets up. */
  #known = new Map<string, Partial<Record<ServiceMetric, Seen>>>();
  #presentSince: Partial<Record<ServiceMetric, number>> = {};
  #rises: Partial<Record<ServiceMetric, OpenRise>> = {};
  #seat = '';
  #ship: ShipService['ship'] = { name: '', className: '' };
  #landed = false;
  #airborneSince = 0;
  #visit: Visit | null = null;

  constructor(timing: Partial<typeof SERVICE_TIMING> = {}) {
    this.#t = { ...SERVICE_TIMING, ...timing };
  }

  /** One look at the ship. Returns a visit that just ended, if any. */
  read(r: ServiceReading, now: number): ShipService | null {
    let done: ShipService | null = null;
    if (r.seat !== this.#seat) {
      done = this.#finish();
      this.#seat = r.seat;
      this.#presentSince = {};
      this.#rises = {};
      this.#airborneSince = 0;
    }
    if (!r.seat) {
      this.#landed = false;
      return done;
    }
    this.#ship = r.ship;
    this.#landed = r.landed;
    this.#airborneSince = r.landed ? 0 : this.#airborneSince || now;
    for (const m of SERVICE_METRICS) this.#metric(m, r.values[m], now);

    const v = this.#visit;
    if (v && ((this.#airborneSince && now - this.#airborneSince >= this.#t.airborneMs) || now - v.lastAt >= this.#t.joinMs)) done = this.#finish() ?? done;
    return done;
  }

  /** Money left the wallet. Counts only while seated in a landed ship. */
  paid(amount: number, now: number): void {
    if (!this.#seat || !this.#landed || !(amount > 0)) return;
    const v = this.#visit;
    if (v) {
      v.payments.push({ at: now, amount });
      v.lastAt = now;
    } else {
      this.#visit = { seat: this.#seat, ship: this.#ship, payments: [{ at: now, amount }], lastAt: now };
    }
  }

  /** The stream ended (game closed, connection lost): what is known of the visit, and a fresh settling time. */
  end(): ShipService | null {
    const done = this.#finish();
    this.#seat = '';
    this.#landed = false;
    this.#presentSince = {};
    this.#rises = {};
    return done;
  }

  #metric(m: ServiceMetric, value: number | undefined, now: number): void {
    if (value === undefined) {
      delete this.#presentSince[m];
      return;
    }
    const since = (this.#presentSince[m] ??= now);
    if (now - since < this.#t.settleMs) return;
    const known = this.#known.get(this.#seat) ?? this.#remember(this.#seat);
    const before = known[m]?.value;
    if (before === undefined || value < before) {
      known[m] = { value };
      return;
    }
    const open = this.#rises[m];
    const growing = !!open && now - open.at < this.#t.joinMs;
    // Small steps wait at the old value until they add up, unless a rise is already under way.
    if (!(value - before >= MIN_RISE[m] || (growing && value > before))) return;
    known[m] = { value };
    if (!this.#landed) return; // refuelled in flight by another player, or a reading from the air
    this.#rises[m] = growing ? { ...open!, to: value, at: now } : { from: before, to: value, start: now, at: now, since };
    if (this.#visit && now - this.#lastPayment() <= this.#t.lateMs) this.#visit.lastAt = now;
  }

  #remember(seat: string): Partial<Record<ServiceMetric, Seen>> {
    const fresh = {};
    this.#known.set(seat, fresh);
    if (this.#known.size > MAX_SEATS) this.#known.delete(this.#known.keys().next().value as string);
    return fresh;
  }

  #lastPayment(): number {
    const p = this.#visit?.payments ?? [];
    return p.length ? p[p.length - 1].at : 0;
  }

  #finish(): ShipService | null {
    const v = this.#visit;
    this.#visit = null;
    if (!v) return null;
    const first = v.payments[0].at;
    // Near a payment; or, when the value was not being sent at that payment, as soon as it shows.
    const paidFor = (r: OpenRise) =>
      v.payments.some((p) => r.start >= p.at - this.#t.riseBeforeMs && r.start - p.at <= (r.since > p.at ? this.#t.lateMs : this.#t.riseAfterMs));
    const rose: ShipService['rose'] = {};
    for (const m of SERVICE_METRICS) {
      const r = this.#rises[m];
      if (r && paidFor(r)) rose[m] = { from: r.from, to: r.to };
    }
    this.#rises = {};
    return { at: new Date(first).toISOString(), ship: v.ship, rose, payments: v.payments.map((p) => ({ at: new Date(p.at).toISOString(), amount: p.amount })) };
  }
}
