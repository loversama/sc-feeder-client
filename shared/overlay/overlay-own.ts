/**
 * What the overlays know beyond the party's roster: your own game (never sent anywhere, it only goes to your own
 * overlay windows) and the jumps of the people who already share their place with you.
 */
import type { Trip } from '../telemetry/trip';

export type OwnNow = {
  /** 'scm', 'navigation', '' = not said */
  mode: string;
  shieldPower: boolean | null;
  trip: Trip | null;
  spool: number;
  calibration: number;
  ship: { className: string; hull: number | null; shields: number | null; faces: number[] } | null;
  status: 'foot' | 'ship' | 'downed' | 'dead';
  health: number | null;
  o2: number | null;
};

/** `trips` by `<scope>:<id>:<ship key>`. */
export type OverlayLive = { own: OwnNow | null; trips: Record<string, Trip> };
