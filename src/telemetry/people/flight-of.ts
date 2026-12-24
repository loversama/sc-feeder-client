/**
 * What the Flight panel reads when it shows somebody else's ship: their shared ship and jump, and nothing of the
 * viewer's own (no `local`, not `own`). Pure.
 */
import type { Ship } from '../../../shared/telemetry/live-model';
import type { TrendSample } from '../../../shared/telemetry/page-types';
import type { Trip as OwnTrip } from '../../../shared/telemetry/trip';
import type { Trip } from '../cams/rules/ship-trip';

/** Speed of one ship over the last two minutes: [second, m/s]. */
export type Speeds = [number, number | null][];

export const flightTrip = (t: Trip | null | undefined): OwnTrip | null =>
  t ? { stage: t.stage, origin: null, target: { id: t.to, name: t.to }, charge: 1, progress: t.progress, eta: t.eta, distance: t.distance ?? null, speed: t.speed ?? null, joined: false, since: 0 } : null;

/** No history line while the speed hasn't changed: it would be a flat stroke that says nothing. */
const trendOf = (speeds: Speeds): TrendSample[] => (new Set(speeds.flatMap(([, v]) => (v === null ? [] : [v]))).size > 1 ? speeds.map(([at, v]) => [at, v, null, null, null, null, null]) : []);

export const flightSource = (ship: Ship, trip: Trip | null | undefined, speeds: Speeds | undefined) => ({ ship, trip: flightTrip(trip), trend: trendOf(speeds ?? []), local: null, own: false });
