/**
 * What the Flight panel says in each mode (pure, tested). The panel keeps its size and its places; only the
 * readings change. What the game does not send reads "—".
 */
import { fmt, IC, lvlTank, type Level, type Ship } from '../../../shared/telemetry/live-model';
import type { SituationState } from '../../../shared/telemetry/situation';
import type { TripStage } from '../../../shared/telemetry/trip';

export type FlightMode = 'scm' | 'nav' | 'quantum' | 'landing';
const JUMP: ReadonlySet<TripStage> = new Set<TripStage>(['travelling', 'arrived', 'interrupted']);

export function flightMode(ship: Pick<Ship, 'mode' | 'landed'>, stage: TripStage | null, st: Pick<SituationState, 'now'> | null): FlightMode {
  if (stage && JUMP.has(stage)) return 'quantum';
  // on the ground it flies as it would fly (SCM or NAV); 'landing' is coming in, gear out
  if (!ship.landed && st?.now === 'landing') return 'landing';
  return ship.mode === 'navigation' ? 'nav' : 'scm';
}

/** The mode in the panel's title. */
export function modeTitle(mode: FlightMode, ship: Pick<Ship, 'mode' | 'modeLabel'>, stage: TripStage | null): string {
  if (mode === 'quantum') return stage === 'arrived' ? 'Arrived' : stage === 'interrupted' ? 'Interrupted' : 'In quantum';
  if (mode === 'landing') return 'Landing';
  return ship.modeLabel;
}

/** Quantum fuel when the jump began, to say what it took. A jump first seen under way has no known start. */
export type FuelState = { jumping: boolean; from: number | null };
export function stepFuel(prev: FuelState | null, r: { stage: TripStage | null; joined: boolean; qt: number | null }): FuelState {
  const jumping = !!r.stage && JUMP.has(r.stage);
  // before a jump: remember the last level, so the start is the level it began with
  if (!jumping) return { jumping, from: r.qt ?? prev?.from ?? null };
  if (r.joined && !prev?.jumping) return { jumping, from: null };
  return { jumping, from: prev?.from ?? null };
}

const ICONS = {
  ground: 'M3 20.5h18M12 3.5v11M8 11l4 4 4-4',
  climb: 'M4 17l6-6 4 4 6-8M15 7h5v5',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  g: 'M12 3v18M6 9l6-6 6 6M6 15l6 6 6-6',
  speed: 'M4 17a8.5 8.5 0 1 1 16 0M12 15l4-5',
  gear: 'M12 3v8M8 11h8M12 11l-4 7M12 11l4 7M5 20h5M14 20h5',
  vtol: 'M4 5h16M8 5v5M16 5v5M8 13.5v7M5.5 18 8 20.5l2.5-2.5M16 13.5v7M13.5 18l2.5 2.5 2.5-2.5',
  light: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V15h7v-1.1A6 6 0 0 0 12 3z',
  boost: 'M5 18l7-6-7-6M12.5 18l7-6-7-6',
  decoy: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM12 2.5v3.5M12 18v3.5M2.5 12H6M18 12h3.5M5.3 5.3l2.5 2.5M16.2 16.2l2.5 2.5M18.7 5.3l-2.5 2.5M7.8 16.2l-2.5 2.5',
  noise: 'M3 12h2.5l2-6 3 13 3-15 2.5 11 1.5-3H21',
  gimbal: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM4 8V4h4M20 8V4h-4M4 16v4h4M20 16v4h-4',
  hydrogen: 'M12 3s-6.5 7.2-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10.2 12 3 12 3z',
  quantum: 'M12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM3 12c0-2.4 4-4.3 9-4.3s9 1.9 9 4.3-4 4.3-9 4.3S3 14.4 3 12zM12 2.5v3M12 18.5v3',
};

export type FlightCell = { key: string; name: string; icon: string; value: string; unit: string; level?: Level | 'acc' };
const GEAR: Record<string, string> = { deployed: 'Down', retracted: 'Up', deploying: 'Lowering', retracting: 'Raising' };

/** Metres as [value, unit]. */
export const heightText = (m: number | null): [string, string] => (m === null ? ['—', ''] : m >= 10_000 ? [(m / 1000).toFixed(1), 'km'] : [fmt(m), 'm']);
/** The ship's own speed; the game reports 0 during a jump, which the trip covers. */
export const speedText = (v: number | null): [string, string] => (v === null ? ['—', ''] : Math.abs(v) < 0.5 ? ['0', 'm/s'] : Math.abs(v) >= 10_000 ? [fmt(v / 1000), 'km/s'] : [fmt(v), 'm/s']);

/** Eight readings (during a jump only what the trip above does not say); the first four are the ones that stay when the panel is low. */
export function flightCells(mode: FlightMode, s: Ship, fuelFrom: number | null): FlightCell[] {
  const cell = (key: string, name: string, icon: string, value: string | null, unit = '', level?: FlightCell['level']): FlightCell => ({ key, name, icon, value: value ?? '—', unit: value === null ? '' : unit, level });
  const pct = (key: string, name: string, icon: string, p: number | null, level?: FlightCell['level']) => cell(key, name, icon, p === null ? null : `${p}`, '%', level);
  const climb = s.climb === null ? null : Math.round(s.climb);
  const heading = s.readouts.find((r) => r.label === 'Heading');
  const height = heightText(s.altitude);
  const guns = s.weapons.reduce((n, w) => n + w.count, 0);
  const ready = s.weapons.reduce((n, w) => n + (w.state === 'ready' ? w.count : 0), 0);
  const cm = (label: string) => s.cms.find((c) => c.label === label)?.amount;
  const used = fuelFrom !== null && s.qt !== null && fuelFrom >= s.qt ? fuelFrom - s.qt : null;

  const C = {
    alt: () => cell('alt', 'Altitude', ICONS.ground, height[1] ? height[0] : null, height[1]),
    climb: () => cell('climb', climb !== null && climb < 0 ? 'Sinking' : 'Climbing', ICONS.climb, climb === null ? null : fmt(Math.abs(climb)), 'm/s'),
    hdg: () => cell('hdg', 'Heading', ICONS.compass, heading?.value ?? null, heading?.unit),
    g: () => cell('g', 'G-force', ICONS.g, s.g === null ? null : s.g.toFixed(1), 'g'),
    boost: () => pct('boost', s.boosting ? 'Boosting' : 'Boost', ICONS.boost, s.boost, s.boosting ? 'acc' : undefined),
    guns: () => cell('guns', 'Guns ready', IC.target, guns ? `${ready}` : null, `/ ${guns}`),
    decoy: () => cell('decoy', 'Decoys', ICONS.decoy, cm('Decoy') === undefined ? null : `${cm('Decoy')}`),
    noise: () => cell('noise', 'Noise', ICONS.noise, cm('Noise') === undefined ? null : `${cm('Noise')}`),
    gimbal: () => cell('gimbal', 'Gimbals', ICONS.gimbal, s.gimbalsLocked === null ? null : s.gimbalsLocked ? 'Locked' : 'Free'),
    gear: () => cell('gear', 'Gear', ICONS.gear, s.gear ? (GEAR[s.gear] ?? s.gear) : null, '', s.gear === 'deployed' ? 'acc' : undefined),
    vtol: () => cell('vtol', 'VTOL', ICONS.vtol, s.vtol ? (s.vtol === 'deployed' ? 'On' : s.vtol === 'retracted' ? 'Off' : 'Moving') : null, '', s.vtol === 'deployed' ? 'acc' : undefined),
    lights: () => cell('lights', 'Lights', ICONS.light, s.lights === null ? null : s.lights ? 'On' : 'Off'),
    h2: () => pct('h2', 'Hydrogen', ICONS.hydrogen, s.h2, lvlTank(s.h2)),
    qt: () => pct('qt', 'QT fuel', ICONS.quantum, s.qt, lvlTank(s.qt)),
    used: () => pct('used', 'Fuel used', ICONS.quantum, used),
  };
  const ORDER: Record<FlightMode, (keyof typeof C)[]> = {
    scm: ['alt', 'climb', 'hdg', 'gear', 'guns', 'decoy', 'noise', 'gimbal'],
    nav: ['alt', 'climb', 'hdg', 'qt', 'g', 'boost', 'h2', 'gear'],
    quantum: ['hdg', 'qt', 'used', 'h2'],
    landing: ['gear', 'climb', 'vtol', 'hdg', 'g', 'boost', 'lights', 'h2'],
  };
  const out = ORDER[mode].map((k) => C[k]());
  // under the jump: only what is known and not said above
  return mode === 'quantum' ? out.filter((c) => c.value !== '—') : out;
}

const SHORT: Record<string, string> = {
  'Gravity Compensation': 'Gravity', 'Wind Compensation': 'Wind', 'Proximity Assist': 'Proximity', 'Speed Limiter': 'Limiter', 'Cruise Mode': 'Cruise', 'G-Safe Disabled By Boost': 'G-Safe boost',
  'Spacebreak Enables Boost': 'Brake boost', 'Proximity Assist Landing': 'Landing', 'Proximity Assist Lane': 'Lane', 'Command Behaviour': 'Command', 'Command Behavior': 'Command',
};
export const assistName = (label: string) => SHORT[label] ?? label;
