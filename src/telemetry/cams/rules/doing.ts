/** What every ship on the wall is doing. The rules remember the last look (hits, shields that were up), so each ship has its own. */
import { stepSituation, type SituationState } from '../../../../shared/telemetry/situation';
import type { Doing, Trip } from './ship-trip';
import type { Ship } from '../../../../shared/telemetry/live-model';

/** Before the first look. */
export const CALM: Doing = { now: 'cruise', shields: 'unknown', faces: [], problems: [] };

export function doings() {
  // One memory per panel and ship: who reports the ship may change, and with it the name it is reported under.
  const states = new Map<string, SituationState>();
  return {
    step(id: string, ship: Ship, trip: Trip | null, at: number, ageMs = 0): Doing {
      const s = stepSituation(states.get(id) ?? null, { at, ship: { ...ship, vehicleKey: `${id} ${ship.className}` }, trip: trip?.stage ?? null, ageMs });
      states.set(id, s);
      return { now: s.now, shields: s.shields, faces: s.faces, problems: s.problems };
    },
    /** Whoever is gone. */
    keep(ids: Set<string>) {
      for (const id of states.keys()) if (!ids.has(id)) states.delete(id);
    },
  };
}
