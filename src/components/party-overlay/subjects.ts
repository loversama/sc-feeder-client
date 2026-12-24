/** What the overlays show, as the effects want it (shared/overlay/overlay-effects). */
import type { Subject } from '../../../shared/overlay/overlay-effects';
import type { OwnNow } from '../../../shared/overlay/overlay-own';
import type { OverlayMember, OverlayShip } from '../../../shared/overlay/overlay-resolve';
import { drivePowersShieldsDown } from '../../../shared/telemetry/situation';
import type { Trip } from '../../../shared/telemetry/trip';

export const personSubject = (key: string, m: OverlayMember): Subject => ({ kind: 'person', key, person: { status: m.status, health: m.health } });

/** `own`: you are aboard it. `shared`: the jump of somebody aboard who shares their place with you. */
export function shipSubject(key: string, ship: OverlayShip, own: OwnNow | null, shared: Trip | null = null): Subject {
  const harmless = own ? drivePowersShieldsDown(own.mode, own.trip?.stage ?? null) || own.shieldPower === false : undefined;
  return {
    kind: 'ship',
    key,
    ship: { hull: ship.hull, shields: ship.shields, faces: ship.faces, ...(own ? { harmless } : {}) },
    ...(own ? { mode: own.mode, trip: own.trip, spool: own.spool, calibration: own.calibration } : { trip: shared }),
  };
}
