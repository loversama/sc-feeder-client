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
  missile?: 'flashing' | 'on';
  /** How long the game has said nothing, once that is worth a label (quietSeconds); the rest is the last state. */
  quietS?: number;
};

/** Whole seconds of silence from 30 s on, as the Telemetry page says "Last seen"; undefined before that. */
export const quietSeconds = (now: number, lastFrameAt: number): number | undefined => (now - lastFrameAt >= 30_000 ? Math.floor((now - lastFrameAt) / 1000) : undefined);

/** `trips` by `<scope>:<id>:<ship key>`. */
export type OverlayLive = { own: OwnNow | null; trips: Record<string, Trip> };
