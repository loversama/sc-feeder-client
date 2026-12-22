/**
 * Where people are and the jump they are on, from the map's own list for the same party or org. Only who shares their
 * location is on it. The map's list has ids of its own, so people are matched by the name both lists show.
 */
import type { MapPerson } from './map';
import { placeOf, secondsLeft, tripEnds, tripLost, tripProgress, whereText } from './map';
import type { Trip } from './ship-trip';

export type Spot = { here: string; system: string };
/** An older position says nothing about now. */
const FRESH_MS = 60_000;

export function placesOf(people: MapPerson[], now: number) {
  const by = new Map<string, MapPerson | null>();
  for (const p of people) {
    const k = p.name.toLowerCase();
    by.set(k, by.has(k) ? null : p); // two with one name: neither
  }
  return (name: string): { spot: Spot | null; trip: Trip | null } => {
    const pos = by.get(name.toLowerCase())?.position;
    if (!pos || now - Date.parse(pos.seenAt) > FRESH_MS) return { spot: null, trip: null };
    const [here, ...rest] = pos.place && placeOf(pos) ? whereText(pos).split(', ') : [];
    const t = pos.trip;
    const to = t && (tripEnds(pos).to?.name ?? t.to?.name);
    return {
      spot: here ? { here, system: rest.join(', ') } : null,
      trip: t?.phase === 'travelling' && to && !tripLost(t, now) ? { stage: 'travelling', to, eta: secondsLeft(t, now), progress: tripProgress(t, now) } : null,
    };
  };
}
