/**
 * What the player is doing in the ship, and what is wrong with it. Pure: only types and names come from
 * live-model, so the website can copy the file. Tried on real recordings (test/telemetry-page/situation.test.ts).
 *
 * Feed every reading to `stepSituation` with the state it returned last time.
 *  - Jump and fight show at once. Everything else has to last SETTLE_MS, and a fight holds for FIGHT_MS after the
 *    last hit, so the page does not flicker.
 *  - `busy` (someone is pointing at the page) keeps the view as it is. It catches up afterwards.
 *  - Shields at zero are only "down" when they fell while their generator was running. Without power (NAV mode,
 *    a jump, switched off) they are "off". Never seen up with power: "empty", which says nothing about why.
 *  - A section the game does not send is unknown. It is never a problem.
 */
import { faceLabel, type Ship } from './live-model';
import type { TripStage } from './trip';

export type Situation = 'cruise' | 'fight' | 'jump' | 'landing' | 'damage';
export type ShieldState = 'unknown' | 'up' | 'off' | 'down' | 'empty';
export type ProblemKey = 'missile' | 'shields' | 'face' | 'hull' | 'plant' | 'engines' | 'generator' | 'coolers' | 'life';
export type Problem = { key: ProblemKey; level: 'warn' | 'bad'; title: string; say: string };

export type SituationReading = {
  /** ms, any clock that only goes forward */
  at: number;
  ship: Ship;
  /** null = not known (another player, or an older game version). A jump is then not guessed. */
  trip: TripStage | null;
  busy?: boolean;
};

export type SituationState = {
  now: Situation;
  shields: ShieldState;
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
const grounded = (s: Ship) => s.landed || s.gear === 'deployed' || s.gear === 'deploying';

function shieldState(s: Ship, before: ShieldState): ShieldState {
  if (s.shields === null) return 'unknown';
  const gen = powered(s, 'Shield gen');
  if (gen === false) return 'off';
  if (s.shields > 0) return 'up';
  return gen && (before === 'up' || before === 'down') ? 'down' : 'empty';
}

function findProblems(s: Ship, shields: ShieldState, facesUp: boolean[]): Problem[] {
  const out: Problem[] = [];
  const add = (key: ProblemKey, level: 'warn' | 'bad', title: string, say: string) => out.push({ key, level, title, say });
  const flying = !!s.flight && !grounded(s);
  const nav = s.mode === 'navigation';
  if (lit(s, 'misl')) add('missile', 'bad', 'Missile incoming', 'Use decoys');
  if (shields === 'down') add('shields', 'bad', 'Shields down', 'No protection');
  else if (shields === 'up' && s.faces.length > 1) {
    const gone = s.faces.flatMap((f, i) => (f === 0 && facesUp[i] ? [faceLabel(s.faces.length, i)] : []));
    if (gone.length === 1) add('face', 'bad', `${gone[0]} shield down`, 'Turn that side away');
    else if (gone.length) add('face', 'bad', `${gone.length} shield sides down`, gone.join(', '));
  }
  if (s.hull !== null && s.hull < 30) add('hull', 'bad', 'Hull nearly gone', 'Land and repair');
  else if (s.hull !== null && s.hull < 60) add('hull', 'warn', 'Hull damaged', 'Repair when you land');
  if (flying && powered(s, 'Power plant') === false) add('plant', 'bad', 'Power plant off', 'Switch it on');
  if (flying && powered(s, 'Engines') === false) add('engines', 'bad', 'Engines off', 'Switch them on');
  if (flying && !nav && powered(s, 'Shield gen') === false) add('generator', 'warn', 'Shield generator off', 'Switch it on');
  if (flying && powered(s, 'Coolers') === false) add('coolers', 'warn', 'Coolers off', 'Switch them on');
  if (flying && powered(s, 'Life support') === false) add('life', 'warn', 'Life support off', 'Switch it on');
  return out;
}

export function stepSituation(prev: SituationState | null, r: SituationReading): SituationState {
  const s = r.ship;
  const gap = prev ? r.at - prev._at : Infinity;
  const p = prev && prev._ship === s.vehicleKey && gap >= 0 && gap < GAP_MS ? prev : null;

  const shields = shieldState(s, p?.shields ?? 'unknown');
  const facesUp = s.faces.map((f, i) => shields === 'up' && (f > 0 || (p?._facesUp[i] ?? false)));

  const since: SituationState['_since'] = {};
  const problems = findProblems(s, shields, facesUp)
    .filter((x) => {
      since[x.key] = p?._since[x.key] ?? r.at;
      return AT_ONCE.has(x.key) || r.at - since[x.key]! >= SETTLE_MS;
    })
    .sort((a, b) => Number(b.level === 'bad') - Number(a.level === 'bad'));

  const struck = lit(s, 'hit') || lit(s, 'misl') || (p?._hull != null && s.hull !== null && s.hull < p._hull);
  const fightUntil = struck ? r.at + FIGHT_MS : (p?._fightUntil ?? 0);

  const want: Situation = r.trip && JUMP.has(r.trip) ? 'jump'
    : r.at < fightUntil ? 'fight'
    : grounded(s) ? 'landing'
    : problems.some((x) => x.level === 'bad') ? 'damage'
    : 'cruise';
  const wantSince = p && p._want === want ? p._wantSince : r.at;
  const settled = want === 'jump' || want === 'fight' || r.at - wantSince >= SETTLE_MS;
  const now = !p ? want : r.busy || !settled ? p.now : want;

  return { now, shields, problems, _at: r.at, _ship: s.vehicleKey, _hull: s.hull, _fightUntil: fightUntil, _want: want, _wantSince: wantSince, _facesUp: facesUp, _since: since };
}
