/**
 * A quantum trip, worked out from what the game reports frame by frame. Pure and without imports: the same
 * file can be copied into the website for the map's plot line. Tested on both jumps of a real recording
 * (test/telemetry-page/trip.test.ts).
 *
 * Feed every reading to `stepTrip` with the state it returned last time.
 *  - Progress is 1 - remaining / distance at the start. It never goes back.
 *  - Nothing is guessed. No destination from the game: `target` is null. First seen in mid-jump: `joined`,
 *    with no origin and no progress, only time and distance left.
 *  - A jump that ends close to its goal has arrived; one that ends far from it was interrupted.
 *  - "Arrived" and "interrupted" stay up for a few seconds, whatever the drive does meanwhile, so a jump of
 *    a third of a second (they exist) reads calmly.
 */
export type TripPlace = { id: string; name: string };
export type DrivePhase = 'unknown' | 'off' | 'idle' | 'aligning' | 'travelling' | 'cooldown';

export type TripReading = {
  /** ms, any clock that only goes forward */
  at: number;
  /** Master mode is NAV. */
  nav: boolean;
  phase: DrivePhase;
  /** 0..100 */
  spool: number;
  calibration: number;
  target: TripPlace | null;
  /** seconds */
  eta: number | null;
  /** metres left */
  distance: number | null;
  /** The innermost place the player is at. */
  here: TripPlace | null;
};

export type TripStage =
  | 'none' // not in NAV, no jump
  | 'idle' // NAV, drive ready, no destination
  | 'charging' // spooling or calibrating
  | 'ready' // both done
  | 'aligning'
  | 'travelling'
  | 'arrived'
  | 'interrupted'
  | 'cooldown';

export type Trip = {
  stage: TripStage;
  origin: TripPlace | null;
  target: TripPlace | null;
  /** 0..1 before the jump: spool is the first half, calibration the second. */
  charge: number;
  /** 0..1 along the way; null when the start is not known. */
  progress: number | null;
  eta: number | null;
  distance: number | null;
  /** m/s over the last stretch; null when not moving. */
  speed: number | null;
  /** First seen when it was already under way. */
  joined: boolean;
  /** When this stage began (clock of the readings). */
  since: number;
  /** Another player's jump only: the server knows the destination as "near" this place, not the place itself. */
  near?: true;
};

/** Internal memory; keep it, do not read it. */
export type TripState = Trip & { _start: number | null; _last: { at: number; m: number } | null; _lastEta: number | null; _phase: DrivePhase | null; _at: number; _route: TripPlace | null };

const HOLD_MS = 6000;
/** A gap this long and we no longer know how the jump began. */
const GAP_MS = 10_000;
const ARRIVED_SHARE = 0.03;
const ARRIVED_ETA_S = 2.5;

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));
const same = (a: TripPlace | null, b: TripPlace | null) => !!a && !!b && a.id === b.id;

export function stepTrip(prev: TripState | null, r: TripReading): TripState {
  const gap = prev ? r.at - prev._at : Infinity;
  const p = prev && gap < GAP_MS && gap >= 0 ? prev : null;
  const charge = clamp01((r.spool / 100) * 0.5 + (r.calibration / 100) * 0.5);
  const distance = r.distance !== null && r.distance > 0 ? r.distance : null;
  const base = { eta: r.eta, distance, charge, speed: null, _last: null, _lastEta: r.eta, _phase: r.phase, _at: r.at, _route: null as TripPlace | null };
  const stage = (s: TripStage, rest: Partial<TripState>): TripState => ({
    origin: null, target: null, progress: null, joined: false, _start: null, ...base, ...rest, stage: s, since: p && p.stage === s ? p.since : r.at,
  });

  if (r.phase === 'travelling') {
    const going = p?.stage === 'travelling';
    // Another goal, or clearly more to go than a moment ago: a new trip, and we did not see it begin.
    const another = going && ((!!r.target && !!p.target && !same(r.target, p.target)) || (distance !== null && p.distance !== null && distance > p.distance * 1.02 + 1000));
    const fresh = !going || another;
    const joined = fresh ? !p || another || p._phase === 'travelling' : p.joined;
    const start = joined ? null : Math.max(fresh ? 0 : (p!._start ?? 0), distance ?? 0) || null;
    const before = fresh ? 0 : (p!.progress ?? 0);
    const progress = start !== null ? (distance !== null ? Math.max(before, clamp01(1 - distance / start)) : before) : null;
    // Speed over at least a quarter second, so one uneven frame does not make it jump. The game repeats the
    // same distance for several frames when it stutters: that is no reading, not a standstill.
    const last = fresh ? null : p!._last;
    const dt = last ? (r.at - last.at) / 1000 : 0;
    const sample = distance !== null && (!last || (dt >= 0.25 && distance !== last.m));
    return stage('travelling', {
      joined,
      origin: fresh ? (joined ? null : (p?.origin ?? r.here)) : p!.origin,
      target: r.target ?? (another || (fresh && p?.stage !== 'aligning') ? null : (p?.target ?? null)),
      progress,
      charge: 1,
      speed: sample && last ? Math.max(0, (last.m - distance!) / dt) : fresh ? null : p!.speed,
      _route: r.here,
      _start: start,
      _last: sample ? { at: r.at, m: distance! } : last,
    });
  }

  // The jump just ended.
  if (p?.stage === 'travelling') {
    const left = p.distance;
    const arrived = (p._lastEta !== null && p._lastEta <= ARRIVED_ETA_S) || (left !== null && p._start !== null && left <= p._start * ARRIVED_SHARE);
    return stage(arrived ? 'arrived' : 'interrupted', { origin: p.origin, target: p.target, joined: p.joined, progress: arrived ? 1 : p.progress, distance: arrived ? 0 : left, eta: null, _start: p._start, _route: p._route });
  }
  // Say how it ended for a moment. Only a new jump, or leaving NAV for good, cuts that short.
  if ((p?.stage === 'arrived' || p?.stage === 'interrupted') && r.at - p.since < HOLD_MS && r.phase !== 'aligning') {
    // The game names the place a second or so later: that is a report, not a guess. Until then it still says
    // the region flown through ("Stanton"), which is not where we arrived.
    const target = p.target ?? (p.stage === 'arrived' && r.here && !same(r.here, p.origin) && !same(r.here, p._route) ? r.here : null);
    return stage(p.stage, { origin: p.origin, target, joined: p.joined, progress: p.progress, distance: p.distance, eta: null, _start: p._start, _route: p._route });
  }
  if (r.phase === 'aligning') return stage('aligning', { origin: p?.stage === 'aligning' ? p.origin : r.here, target: r.target ?? (p?.stage === 'aligning' ? p.target : null), charge: 1 });
  if (r.phase === 'cooldown') return stage('cooldown', { origin: r.here, charge: clamp01(r.spool / 100) });
  if (r.phase !== 'idle' || !r.nav) return stage('none', {});
  if (r.spool >= 100 && r.calibration >= 100) return stage('ready', { origin: r.here, target: r.target });
  if (r.spool < 100 || r.calibration > 0 || r.target) return stage('charging', { origin: r.here, target: r.target });
  return stage('idle', { origin: r.here });
}

/** The public part, for sending to a page. */
export function tripOf(s: TripState): Trip {
  const { stage, origin, target, charge, progress, eta, distance, speed, joined, since } = s;
  return { stage, origin, target, charge, progress, eta, distance, speed, joined, since };
}
