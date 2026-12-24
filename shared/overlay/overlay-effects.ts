/**
 * What just happened, from two successive states of the overlays: a shield side hit, hull or health damage, NAV
 * switched on, how a jump stands. The one place that decides it, for both overlays. Pure (tested in test/overlay).
 *
 *  - Feed `stepEffects` everything shown, with the state it returned last time. Anything not in the call is
 *    forgotten: the first values after connecting, a ship change and a gap in the signal never trigger.
 *  - Repairs, healing and recharging are nothing. So are shields going down because of NAV mode or the drive.
 *  - A kind of effect restarts at most twice a second per ship or person, and never more than FLASH_LIMIT flashes
 *    start in any second over the whole overlay (photosensitive players). Past that, no blink: `blink` is false.
 */
import type { Trip, TripStage } from '../telemetry/trip';
import type { OverlayStatus } from './overlay-resolve';

export type EffectsMode = 'on' | 'calm' | 'off';

export type ShipSample = {
  hull: number | null;
  shields: number | null;
  faces: number[];
  /**
   * Shields falling now mean nothing (NAV mode, the drive, the generator off). true / false when the game tells us
   * (your own ship); absent for another player, where only the way they fall can say.
   */
  harmless?: boolean;
};
export type PersonSample = { status: OverlayStatus; health: number | null };

export type Hit =
  | { kind: 'side'; faces: number[]; down: boolean }
  | { kind: 'hull'; strength: 1 | 2 }
  | { kind: 'health'; strength: 1 | 2 }
  | { kind: 'down' };

/** Less than this is a flicker of rounding, not a hit. */
const SHIELD_STEP = 2;
const HEALTH_STEP = 2;
const HARD_HULL = 10;
const HARD_HEALTH = 20;
/**
 * Every side still up falling together is how NAV mode drains them (to nothing in 6 to 10 s, a snapshot a second).
 * One step of that stays under this; only a heavier fall of all of them counts.
 */
const DRAIN_STEP = 30;

export const LOW_HULL = 25;
export const LOW_HEALTH = 25;
export const FLASH_LIMIT = 3;
const RESTART_MS = 500;
/** Your ship's values may arrive a little after the game said NAV is over: still the drain, not a hit. */
const QUIET_MS = 3000;
export const ENDED_MS = 6000;

const facesOf = (s: ShipSample) => (s.faces.length ? s.faces : s.shields === null ? [] : [s.shields]);

export function shipHits(prev: ShipSample | undefined, next: ShipSample): Hit[] {
  if (!prev) return [];
  const out: Hit[] = [];
  if (prev.hull !== null && next.hull !== null && next.hull < prev.hull) out.push({ kind: 'hull', strength: prev.hull - next.hull >= HARD_HULL ? 2 : 1 });

  const before = facesOf(prev);
  const after = facesOf(next);
  if (prev.harmless || next.harmless || before.length !== after.length) return out;
  const fell = after.flatMap((f, i) => (before[i] - f >= SHIELD_STEP || (f <= 0 && before[i] > 0) ? [i] : []));
  if (!fell.length) return out;
  const unknown = next.harmless === undefined;
  const together = before.every((f, i) => f <= 0 || fell.includes(i));
  if (unknown && together && fell.every((i) => before[i] - after[i] < DRAIN_STEP)) return out;
  out.push({ kind: 'side', faces: fell, down: fell.some((i) => after[i] <= 0) });
  return out;
}

const up = (s: PersonSample) => s.status === 'foot' || s.status === 'ship';

export function personHits(prev: PersonSample | undefined, next: PersonSample): Hit[] {
  if (!prev || !up(prev)) return [];
  if (next.status === 'downed' || next.status === 'dead') return [{ kind: 'down' }];
  if (!up(next) || prev.health === null || next.health === null || prev.health - next.health < HEALTH_STEP) return [];
  return [{ kind: 'health', strength: prev.health - next.health >= HARD_HEALTH ? 2 : 1 }];
}

export type Subject =
  | { kind: 'ship'; key: string; ship: ShipSample; /** master mode, your own ship only */ mode?: string; trip?: Trip | null; spool?: number; calibration?: number }
  | { kind: 'person'; key: string; person: PersonSample };

/** `n` goes up each time the effect starts again. */
type Start = { n: number; blink: boolean };
export type Jump = {
  trip: Trip;
  /** when its time left was read (the countdown runs from there) */
  at: number;
  /** 0..100, your own ship only: another player's drive says no numbers */
  spool?: number;
  calibration?: number;
  /** the line never goes back below this */
  floor: number;
  /** and the distance left never goes back above this */
  cap: number;
};

/** The distance left now: down to nothing when the countdown is, evenly between reports. */
export function farAt(j: Jump, now: number): number | null {
  const { stage, distance, eta } = j.trip;
  if (distance === null || stage !== 'travelling' || !eta || eta <= 0) return distance;
  const gone = Math.max(0, Math.min(1, (now - j.at) / 1000 / eta));
  return Math.min(j.cap, distance * (1 - gone));
}

/** Where the line of a jump stands now: from the last report on with the time left, as the countdown does. */
export function wayAt(j: Jump, now: number): number | null {
  const { stage, progress, eta } = j.trip;
  if (progress === null || stage !== 'travelling' || !eta || eta <= 0) return progress;
  const gone = Math.max(0, Math.min(1, (now - j.at) / 1000 / eta));
  return Math.max(j.floor, progress + (1 - progress) * gone);
}
export type Fx = {
  side?: Start & { faces: number[]; down: boolean };
  hull?: Start & { strength: 1 | 2 };
  health?: Start & { strength: 1 | 2 };
  down?: Start;
  /** times NAV was switched on / the drive became ready while watched */
  nav: number;
  ready: number;
  jump?: Jump;
  /** a ship: shields at nothing now are off (NAV, the drive), not shot down */
  quiet?: boolean;
};

type Memo = {
  ship?: ShipSample;
  person?: PersonSample;
  mode: string;
  started: Partial<Record<Hit['kind'], number>>;
  stage: TripStage;
  eta: number | null;
  at: number;
  /** an ended jump is shown until then; 0 = not shown */
  until: number;
  /** shields falling until then mean nothing */
  quiet: number;
};

export type EffectsState = {
  fx: Record<string, Fx>;
  /** when to step again because something on screen ends by itself; null = nothing will */
  nextAt: number | null;
  /** start times of recent flashes (ms) */
  flashes: number[];
  _memo: Record<string, Memo>;
};

/** Flash start times each effect adds, from its own start. */
export const BLINKS = {
  side: [0],
  down: [0],
  health: [0, 320],
  hull: { 1: [0, 320], 2: [0, 320, 640] },
} as const;

function grant(flashes: number[], now: number, offsets: readonly number[]): number[] | null {
  // those starting together are one flash
  const add = offsets.map((o) => now + o).filter((t) => !flashes.some((f) => Math.abs(f - t) < 60));
  const all = [...flashes, ...add].sort((a, b) => a - b);
  return all.every((t) => all.filter((u) => u >= t && u < t + 1000).length <= FLASH_LIMIT) ? all : null;
}

const ORDER: Hit['kind'][] = ['hull', 'down', 'health', 'side'];

export function stepEffects(prev: EffectsState | null, now: number, subjects: Subject[]): EffectsState {
  const fx: Record<string, Fx> = {};
  const memos: Record<string, Memo> = {};
  let nextAt: number | null = null;
  let flashes = (prev?.flashes ?? []).filter((t) => t > now - 1000);
  const hits: Array<{ key: string; hit: Hit }> = [];

  for (const s of subjects) {
    const m = prev?._memo[s.key];
    const before = prev?.fx[s.key];
    const out: Fx = before ? { ...before, jump: undefined } : { nav: 0, ready: 0 };
    const memo: Memo = { mode: '', started: { ...m?.started }, stage: 'none', eta: null, at: now, until: 0, quiet: m?.quiet ?? 0 };
    if (s.kind === 'person') {
      memo.person = s.person;
      for (const hit of personHits(m?.person, s.person)) hits.push({ key: s.key, hit });
    } else {
      if (s.ship.harmless) memo.quiet = now + QUIET_MS;
      memo.ship = s.ship.harmless === false && now < memo.quiet ? { ...s.ship, harmless: true } : s.ship;
      memo.mode = s.mode ?? '';
      for (const hit of shipHits(m?.ship, memo.ship)) hits.push({ key: s.key, hit });
      if (memo.mode === 'navigation' && m?.mode && m.mode !== 'navigation') out.nav++;
      jump(s, m, memo, out, before?.jump, now);
      out.quiet = !!memo.ship.harmless || !!out.jump;
      if (memo.until > now) nextAt = Math.min(nextAt ?? Infinity, memo.until);
    }
    if (!out.jump) delete out.jump;
    fx[s.key] = out;
    memos[s.key] = memo;
  }

  hits.sort((a, b) => ORDER.indexOf(a.hit.kind) - ORDER.indexOf(b.hit.kind));
  for (const { key, hit } of hits) {
    const memo = memos[key];
    const last = memo.started[hit.kind];
    if (last !== undefined && now - last < RESTART_MS) continue;
    memo.started[hit.kind] = now;
    const granted = grant(flashes, now, hit.kind === 'hull' ? BLINKS.hull[hit.strength] : BLINKS[hit.kind]);
    if (granted) flashes = granted;
    const out = fx[key];
    const start = { n: (out[hit.kind]?.n ?? 0) + 1, blink: !!granted };
    if (hit.kind === 'side') out.side = { ...start, faces: hit.faces, down: hit.down };
    else if (hit.kind === 'down') out.down = start;
    else out[hit.kind] = { ...start, strength: hit.strength };
  }
  return { fx, nextAt, flashes, _memo: memos };
}

/** What of a trip is on screen. An end is only told to somebody who saw the jump, and only for a moment. */
function jump(s: Extract<Subject, { kind: 'ship' }>, m: Memo | undefined, memo: Memo, out: Fx, last: Jump | undefined, now: number): void {
  const trip = s.trip;
  if (!trip) return;
  memo.stage = trip.stage;
  if (trip.stage === 'arrived' || trip.stage === 'interrupted') {
    if (m?.stage === trip.stage) memo.until = m.until;
    else if (m?.stage === 'travelling' || (m?.stage === 'aligning' && trip.stage === 'arrived')) memo.until = now + ENDED_MS;
    if (memo.until > now) out.jump = { trip, at: now, floor: 0, cap: Infinity };
    return;
  }
  if (trip.stage === 'none' || trip.stage === 'cooldown') return;
  if (trip.stage === 'ready' && m && m.stage !== 'ready') out.ready++;
  memo.eta = trip.eta;
  memo.at = m && m.stage === trip.stage && m.eta === trip.eta ? m.at : now;
  const same = last?.trip.stage === 'travelling' && trip.stage === 'travelling' && last.trip.target?.id === trip.target?.id;
  out.jump = { trip, at: memo.at, floor: same ? (wayAt(last, now) ?? 0) : 0, cap: same ? (farAt(last, now) ?? Infinity) : Infinity, ...(s.spool === undefined ? {} : { spool: s.spool, calibration: s.calibration ?? 0 }) };
}
