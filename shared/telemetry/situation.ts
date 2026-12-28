/**
 * What the player is doing in the ship, and what is wrong with it. Pure: only types and names come from
 * live-model, so the website can copy the file. Tried on real recordings (test/telemetry-page/situation.test.ts).
 *
 * Feed every reading to `stepSituation` with the state it returned last time.
 *  - Jump and fight show at once. Everything else has to last SETTLE_MS, and a fight holds for FIGHT_MS after the
 *    last hit, so the page does not flicker.
 *  - `busy` (someone is pointing at the page) keeps the view as it is, except for a jump or a fight. It catches up
 *    afterwards.
 *  - A hull that drops by itself is a hit, except near the ground or with the gear out: a hard landing is no fight.
 *  - Shields at zero are only "down" when they fell while their generator was running. Without power (NAV mode,
 *    a jump, switched off) they are "off". Never seen up with power: "empty", which says nothing about why.
 *  - A section the game does not send is unknown. It is never a problem.
 */
import { faceLabel, shieldFaceColor, type Ship } from './live-model';
import type { TripStage } from './trip';
import { MISSILE_STALE_MS, missileAlarm, stepMissile, type MissileAlarm, type MissileMemo } from './missile';

export type Situation = 'cruise' | 'fight' | 'jump' | 'landing' | 'damage';
export type ShieldState = 'unknown' | 'up' | 'off' | 'down' | 'empty';
export type ProblemKey = 'missile' | 'shields' | 'face' | 'hull' | 'plant' | 'engines' | 'generator' | 'coolers' | 'life';
/** `title` says what is wrong, never what to do about it. */
export type Problem = { key: ProblemKey; level: 'warn' | 'bad'; title: string };

export type SituationReading = {
  /** ms, any clock that only goes forward */
  at: number;
  ship: Ship;
  /** null = not known (another player, or an older game version). A jump is then not guessed. */
  trip: TripStage | null;
  busy?: boolean;
  /** how old the data is, where known */
  ageMs?: number;
};

export type SituationState = {
  now: Situation;
  shields: ShieldState;
  /** One per side the ship reports, in the same order. */
  faces: ShieldState[];
  /** Worst first. */
  problems: Problem[];
  /** Internal memory; keep it, do not read it. */
  _at: number;
  _ship: string;
  _hull: number | null;
  _fightUntil: number;
  _want: Situation;
  _wantSince: number;
  _facesUp: boolean[];
  _since: Partial<Record<ProblemKey, number>>;
  _missile: MissileMemo | null;
};

export const SETTLE_MS = 3000;
export const FIGHT_MS = 20_000;
/** A gap this long and we no longer know what happened in between. */
const GAP_MS = 10_000;
/** These speak at once; a switch that is off for a moment (changing mode) is not worth a line. */
const AT_ONCE = new Set<ProblemKey>(['missile', 'shields', 'face', 'hull']);
const JUMP = new Set<TripStage>(['aligning', 'travelling', 'arrived', 'interrupted']);

/** null = the game does not say. */
const powered = (s: Ship, label: string): boolean | null => s.power.find((p) => p.label === label)?.on ?? null;
const lit = (s: Ship, key: string) => s.lamps.some((l) => l.key === key && l.level === 'bad');
/** Close enough to the ground (metres) that a bump explains a damaged hull. */
const LOW_M = 100;
const grounded = (s: Ship) => s.landed || s.gear === 'deployed' || s.gear === 'deploying';

/** NAV mode and the quantum drive take the shields down: that is not being shot down (the overlays ask this too). */
export const drivePowersShieldsDown = (mode: string, trip: TripStage | null) => mode === 'navigation' || (!!trip && JUMP.has(trip));

function shieldState(s: Ship, before: ShieldState, trip: TripStage | null): ShieldState {
  if (s.shields === null) return 'unknown';
  const gen = powered(s, 'Shield gen');
  if (gen === false) return 'off';
  if (s.shields > 0) return 'up';
  if (drivePowersShieldsDown(s.mode, trip)) return 'off';
  return gen && (before === 'up' || before === 'down') ? 'down' : 'empty';
}

function findProblems(s: Ship, shields: ShieldState, facesUp: boolean[], missile: MissileAlarm): Problem[] {
  const out: Problem[] = [];
  const add = (key: ProblemKey, level: 'warn' | 'bad', title: string) => out.push({ key, level, title });
  const flying = !!s.flight && !grounded(s);
  const nav = s.mode === 'navigation';
  if (missile) add('missile', 'bad', missile === 'incoming' ? 'Missile incoming' : 'Missile warning');
  if (shields === 'down') add('shields', 'bad', 'Shields down');
  else if (shields === 'up' && s.faces.length > 1) {
    const gone = s.faces.flatMap((f, i) => (f === 0 && facesUp[i] ? [faceLabel(s.faces.length, i)] : []));
    if (gone.length === 1) add('face', 'bad', `${gone[0]} shield down`);
    else if (gone.length === 2) add('face', 'bad', `${gone[0]} and ${gone[1].toLowerCase()} shields down`);
    else if (gone.length) add('face', 'bad', `${gone.length} shield sides down`);
  }
  if (s.hull !== null && s.hull < 30) add('hull', 'bad', 'Hull nearly gone');
  else if (s.hull !== null && s.hull < 60) add('hull', 'warn', 'Hull damaged');
  if (flying && powered(s, 'Power plant') === false) add('plant', 'bad', 'Power plant off');
  if (flying && powered(s, 'Engines') === false) add('engines', 'bad', 'Engines off');
  if (flying && !nav && powered(s, 'Shield gen') === false) add('generator', 'warn', 'Shield generator off');
  if (flying && powered(s, 'Coolers') === false) add('coolers', 'warn', 'Coolers off');
  if (flying && powered(s, 'Life support') === false) add('life', 'warn', 'Life support off');
  return out;
}

export function stepSituation(prev: SituationState | null, r: SituationReading): SituationState {
  const s = r.ship;
  const gap = prev ? r.at - prev._at : Infinity;
  const p = prev && prev._ship === s.vehicleKey && gap >= 0 && gap < GAP_MS ? prev : null;

  const shields = shieldState(s, p?.shields ?? 'unknown', r.trip);
  const facesUp = s.faces.map((f, i) => shields === 'up' && (f > 0 || (p?._facesUp[i] ?? false)));

  // (old data: nothing is said, and what comes next is seen for the first time)
  const misl = s.lamps.find((l) => l.key === 'misl');
  const heard = s.hasLamps && (r.ageMs ?? 0) < MISSILE_STALE_MS;
  const memo = heard ? stepMissile(p?._missile ?? null, misl?.level === 'bad' ? (misl.blink ? 'flashing' : 'on') : null, r.at) : null;
  const missile = memo ? missileAlarm(memo, r.at) : null;

  const since: SituationState['_since'] = {};
  const problems = findProblems(s, shields, facesUp, missile)
    .filter((x) => {
      since[x.key] = p?._since[x.key] ?? r.at;
      return AT_ONCE.has(x.key) || r.at - since[x.key]! >= SETTLE_MS;
    })
    .sort((a, b) => Number(b.level === 'bad') - Number(a.level === 'bad'));

  const bumped = grounded(s) || (s.altitude !== null && s.altitude < LOW_M);
  const struck = lit(s, 'hit') || missile === 'incoming' || (!bumped && p?._hull != null && s.hull !== null && s.hull < p._hull);
  const fightUntil = struck ? r.at + FIGHT_MS : (p?._fightUntil ?? 0);

  const want: Situation = r.trip && JUMP.has(r.trip) ? 'jump'
    : r.at < fightUntil ? 'fight'
    : grounded(s) ? 'landing'
    : problems.some((x) => x.level === 'bad') ? 'damage'
    : 'cruise';
  const wantSince = p && p._want === want ? p._wantSince : r.at;
  const atOnce = want === 'jump' || want === 'fight';
  const now = !p || atOnce || (!r.busy && r.at - wantSince >= SETTLE_MS) ? want : p.now;

  // With the shields up, a side at zero is down, also when it already was as we started looking.
  const faces = s.faces.map((f): ShieldState => (f > 0 ? 'up' : shields === 'up' ? 'down' : shields));

  return { now, shields, faces, problems, _at: r.at, _ship: s.vehicleKey, _hull: s.hull, _fightUntil: fightUntil, _want: want, _wantSince: wantSince, _facesUp: facesUp, _since: since, _missile: memo };
}

export type ShieldLevel = { pct: number; text: string; color: string; down: boolean };
/** A shield level as shown. A zero says why, if we know; red is only for shot down. */
export function shieldLevel(pct: number, state?: ShieldState): ShieldLevel {
  const down = pct <= 0 && state === 'down';
  return {
    pct,
    text: pct > 0 ? `${pct}%` : down ? 'Down' : state === 'off' ? 'Off' : '0%',
    color: pct > 0 ? shieldFaceColor(pct) : down ? 'var(--tl-bad)' : 'var(--tl-dim)',
    down,
  };
}
/** The total and every side the ship reports (none for a bubble). */
export function shieldLevels(ship: Ship | null, st: SituationState | null): { total: ShieldLevel | null; sides: ({ name: string } & ShieldLevel)[] } {
  const f = ship?.faces ?? [];
  return {
    total: ship?.shields == null ? null : shieldLevel(ship.shields, st?.shields),
    sides: f.length > 1 ? f.map((p, i) => ({ name: faceLabel(f.length, i), ...shieldLevel(p, st?.faces[i]) })) : [],
  };
}
