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

/** The distance left at one reading of a jump, for the speed at the next; kept by the caller. */
export type JumpSamples = Map<string, { at: number; m: number; speed: number | null }>;

export function placesOf(people: MapPerson[], now: number, samples: JumpSamples = new Map()) {
  const by = new Map<string, MapPerson | null>();
  for (const p of people) {
    const k = p.name.toLowerCase();
    by.set(k, by.has(k) ? null : p); // two with one name: neither
  }
  const speedOf = (t: NonNullable<MapPerson['position']['trip']>) => {
    if (t.remainingM === undefined) return null;
    const at = Date.parse(t.updatedAt), last = samples.get(t.id);
    // the same reading again is no standstill: the speed stays what it was
    if (last && at <= last.at) return last.speed;
    const speed = last ? Math.max(0, (last.m - t.remainingM) / ((at - last.at) / 1000)) : null;
    samples.set(t.id, { at, m: t.remainingM, speed });
    return speed;
  };
  return (name: string): { spot: Spot | null; trip: Trip | null } => {
    const pos = by.get(name.toLowerCase())?.position;
    if (!pos || now - Date.parse(pos.seenAt) > FRESH_MS) return { spot: null, trip: null };
    const [here, ...rest] = pos.place && placeOf(pos) ? whereText(pos).split(', ') : [];
    const t = pos.trip;
    const to = t && (tripEnds(pos).to?.name ?? t.to?.name);
    return {
      spot: here ? { here, system: rest.join(', ') } : null,
      trip: t?.phase === 'travelling' && to && !tripLost(t, now) ? { stage: 'travelling', to, eta: secondsLeft(t, now), progress: tripProgress(t, now), distance: t.remainingM ?? null, speed: speedOf(t) } : null,
    };
  };
}
