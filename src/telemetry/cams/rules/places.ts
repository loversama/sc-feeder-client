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

/** The last readings of the distance left in a jump, for its speed; kept by the caller. */
export type JumpSamples = Map<string, { at: number; m: number }[]>;
/** Over this many readings, so that the figure doesn't flicker; after a longer silence it starts again. */
const KEEP = 4;
const GAP_MS = 6_000;

export function placesOf(people: MapPerson[], now: number, samples: JumpSamples = new Map()) {
  const by = new Map<string, MapPerson | null>();
  for (const p of people) {
    const k = p.name.toLowerCase();
    by.set(k, by.has(k) ? null : p); // two with one name: neither
  }
  const speedOf = (t: NonNullable<MapPerson['position']['trip']>) => {
    if (t.joined || t.remainingM === undefined) return null;
    const at = Date.parse(t.updatedAt);
    let seen = samples.get(t.id) ?? [];
    const last = seen[seen.length - 1];
    if (last && at - last.at > GAP_MS) seen = [];
    // the same reading or distance again is no standstill: the figure stays what it was
    if (!seen.length || (at > last.at && t.remainingM !== last.m)) seen = [...seen, { at, m: t.remainingM }].slice(-KEEP);
    samples.set(t.id, seen);
    const [from, to] = [seen[0], seen[seen.length - 1]];
    return to.at > from.at ? Math.max(0, (from.m - to.m) / ((to.at - from.at) / 1000)) : null;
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
