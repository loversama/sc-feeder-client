/** What the compass shows, from telemetry's heading and the positions known. No Electron import. */
import { wayTo, type LivePosition } from '../../../shared/location/carry';
import type { CompassMarker, CompassState } from '../../../shared/location/compass';

/** Somebody whose position you may see. */
export type OtherPosition = { key: string; name: string; bodyId: string | null; lat: number; lon: number; height: number };

/** null: no compass now (on foot, in open space, no telemetry). */
export function compassState(heading: number | null, me: LivePosition | null, others: OtherPosition[]): CompassState | null {
  if (heading === null) return null;
  const markers: CompassMarker[] = [];
  if (me) {
    for (const o of others) {
      const w = wayTo(me, o);
      if (w) markers.push({ key: o.key, label: o.name, bearing: Math.round(w.bearing), distance: Math.round(w.distance), kind: 'party' });
    }
    // The nearest listed place, as long as it is not underfoot.
    if (me.near && me.near.distance > 150) markers.push({ key: `place:${me.near.id}`, label: me.near.name, bearing: Math.round(me.near.bearing), distance: Math.round(me.near.distance / 10) * 10, kind: 'place' });
  }
  return { heading: Math.round(heading * 10) / 10, markers };
}
