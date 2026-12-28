/** What the player sits in right now, for the themes. */
import { buildShip, enumShort, seatVehicle } from '../../shared/telemetry/live-model';
import { stepSituation, type SituationState } from '../../shared/telemetry/situation';
import type { Reading } from '../../shared/themes/choice';
import { getTelemetryService } from './telemetry/telemetry-manager';

let situation: SituationState | null = null;

export function readSeat(): Reading {
  const at = performance.now();
  const service = getTelemetryService();
  if (!service || service.status !== 'streaming') {
    situation = null;
    return { at, ship: '', busy: false };
  }
  const now = Date.now();
  const vehicle = service.state.section('vehicle', now)?.state as Record<string, any> | undefined;
  const actor = service.state.section('actor', now) as Record<string, any> | undefined;
  const trip = service.local.snapshot(now)?.trip?.stage ?? null;
  const aboard = !!vehicle && !!(vehicle.name || vehicle.class_name);
  situation = aboard ? stepSituation(situation, { at, ship: buildShip(vehicle!, service.state.section('weapons', now) as any), trip, ageMs: now - service.state.lastFrameAt }) : null;
  const seated = enumShort(actor?.state?.locomotion) === 'seated';
  return {
    at,
    ship: aboard ? String(vehicle!.class_name || vehicle!.name) : seated ? (seatVehicle(actor!.state.seat_name)?.className ?? '') : '',
    busy: trip === 'travelling' || situation?.now === 'fight' || situation?.now === 'jump',
  };
}
