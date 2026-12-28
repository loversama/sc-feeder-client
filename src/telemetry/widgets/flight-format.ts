/**
 * What the Flight panel says in each state (pure, tested). One skeleton: switch row, one or two big readings,
 * bars or the way line, one row of cells. What the game does not send reads "—".
 */
import { fmt, type Ship } from '../../../shared/telemetry/live-model';
import type { Trip, TripStage } from '../../../shared/telemetry/trip';
import { tripText } from './local-format';

export type FlightMode = 'scm' | 'nav' | 'quantum' | 'landing';

/** The gear is anywhere but up. */
export const gearOut = (s: Pick<Ship, 'gear' | 'landed'>): boolean => !s.landed && !!s.gear && s.gear !== 'retracted';

export function flightMode(ship: Pick<Ship, 'mode'>, stage: TripStage | null, out: boolean): FlightMode {
  // only the jump itself turns the panel into the trip; "arrived" and "interrupted" stand in the switch row
  if (stage === 'travelling') return 'quantum';
  // on the ground it flies as it would fly (SCM or NAV); 'landing' is in the air with the gear out
  if (out) return 'landing';
  return ship.mode === 'navigation' ? 'nav' : 'scm';
}

/** The tag in the panel's title. On the ground there is none: the page's bar says it. */
export function modeTitle(mode: FlightMode, ship: Pick<Ship, 'landed' | 'flight'> | null): string {
  if (mode === 'quantum') return 'Quantum jump';
  if (!ship?.flight || ship.landed) return '';
  return ship.flight.cls === 'gear' ? 'In flight' : ship.flight.label;
}

export type QuantumState = { word: string; hint: string; lit: boolean };
/** The drive in two words, and one short thing to do about it. `drive` null = the ship reports none. */
export function quantumState(trip: Trip | null, drive: { spool: number; calibration: number } | null): QuantumState {
  const t = trip && trip.stage !== 'none' ? trip : null;
  if (!t) return { word: drive ? 'Quantum idle' : 'No quantum drive', hint: drive ? 'Switch to NAV mode to plan a jump' : '', lit: false };
  const text = tripText(t, drive?.spool ?? 0, drive?.calibration ?? 0);
  const word = {
    none: '', idle: 'No destination', charging: (drive?.spool ?? 0) < 100 ? 'Spooling' : 'Calibrating', ready: 'Ready', aligning: 'Lining up',
    travelling: 'In quantum', arrived: 'Arrived', interrupted: 'Interrupted', cooldown: 'Cooling down',
  }[t.stage];
  return { word, hint: text.hint, lit: t.stage !== 'idle' };
}

/** `word`: a state said in a word (gear, VTOL), shown like the words of Flight assists. */
export type FlightCell = { key: string; name: string; value: string; unit: string; word?: boolean; /** takes the room of the cell left out after it */ wide?: boolean };
const GEAR: Record<string, string> = { deployed: 'Down', retracted: 'Up', deploying: 'Lowering', retracting: 'Raising' };
const VTOL: Record<string, string> = { deployed: 'On', retracted: 'Off' };

/** Metres as [value, unit]. */
export const heightText = (m: number | null): [string, string] => (m === null ? ['—', ''] : m >= 10_000 ? [(m / 1000).toFixed(1), 'km'] : [fmt(m), 'm']);
/** The ship's own speed; the game reports 0 during a jump, which the trip covers. */
export const speedText = (v: number | null): [string, string] => (v === null ? ['—', ''] : Math.abs(v) < 0.5 ? ['0', 'm/s'] : Math.abs(v) >= 10_000 ? [fmt(v / 1000), 'km/s'] : [fmt(v), 'm/s']);

/**
 * The row of cells. `split`: height stands above as a big reading. VTOL only for ships that have it; lights
 * stand in Ship systems.
 */
export function flightCells(s: Ship, o: { split?: boolean } = {}): FlightCell[] {
  const cell = (key: string, name: string, value: string | null, unit = ''): FlightCell => ({ key, name, value: value ?? '—', unit: value === null ? '' : unit });
  const state = (key: string, name: string, value: string | null): FlightCell => ({ ...cell(key, name, value), ...(value === null ? {} : { word: true }) });
  const height = heightText(s.altitude);
  const climb = s.climb === null ? null : Math.round(s.climb) || 0;
  const heading = s.readouts.find((r) => r.label === 'Heading');
  return [
    ...(o.split ? [] : [cell('alt', 'Altitude', height[1] ? height[0] : null, height[1])]),
    // no heading, no cell: the climb takes its room, and the others stay where they are
    { ...cell('climb', 'Climb', climb === null ? null : fmt(climb), 'm/s'), ...(heading ? {} : { wide: true }) },
    ...(heading ? [cell('hdg', 'Heading', heading.value, heading.unit)] : []),
    state('gear', 'Gear', s.gear ? (GEAR[s.gear] ?? s.gear) : null),
    ...(s.vtol ? [state('vtol', 'VTOL', VTOL[s.vtol] ?? 'Moving')] : []),
  ];
}

type Assist = Ship['ifcs'][number];
export type AssistRow = Assist & { title: string };
const ASSIST = { proximity: 'Proximity Assist', landing: 'Proximity Assist Landing' };
/**
 * The rows of Flight assists. "Proximity Assist Landing" is no row of its own (it reads like the landing gear): its
 * state is in the hover text of Proximity. A ship that reports it without Proximity keeps the row.
 */
export function assistRows(ifcs: Assist[]): AssistRow[] {
  const landing = ifcs.some((a) => a.label === ASSIST.proximity) ? ifcs.find((a) => a.label === ASSIST.landing) : undefined;
  return ifcs.filter((a) => a !== landing).map((a) => ({
    ...a,
    title: landing && a.label === ASSIST.proximity ? `${a.label}: ${a.state}. Landing: ${landing.state}`
      : a.state === 'armed' ? `${a.label}: enabled, not acting right now` : a.label,
  }));
}

/** The speed beside "In flight" for a ship a friend flies. In NAV mode a 0 is most likely a jump, which is not told us: then none. */
export const lastSpeed = (s: { landed: boolean; speed: number | null; mode: string }) => (s.landed || s.speed === null || (s.mode === 'navigation' && !Math.round(s.speed)) ? '' : `${Math.round(s.speed)} m/s`);
