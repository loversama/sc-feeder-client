/** What the wall reads from the map's list for the same party or org: the website's utils/starmap, only these parts. */
import { getPlace, resolvePlace, type Place } from '../../../../shared/places';

export type MapPlaceRef = { id: string; name?: string };
export type TripPhase = 'planned' | 'travelling' | 'arrived' | 'obstructed' | 'cancelled';
export type MapTrip = { id: string; phase: TripPhase; from?: MapPlaceRef; to?: MapPlaceRef; startedAt: string; updatedAt: string; etaSeconds?: number; remainingM?: number; totalM?: number; /** we only started listening during the jump: start and share done are unknown */ joined?: true };
export type MapPosition = { source: 'log' | 'telemetry'; place?: MapPlaceRef; placeAt?: string; /** the place is only the system (a quantum jump ended somewhere nobody named): draw it as an area, never a point */ placeApprox?: true; /** this place came from a crew mate in the same ship */ placeFromCrew?: true; /** after an arrival: the zones the game named then; while it names only these the player is still at the destination */ placeWithin?: string[]; seenAt: string; trip?: MapTrip };
export type MapLive = {
  status: string;
  ship?: string;
  /** the ship itself: class, hull, shield faces (utils/starmap/ships.ts checks it) */
  vessel?: { className: string; hull: number | null; shields: number | null; faces: number[] };
  /** on foot: health 0..100 and heart rate in beats a minute */
  health?: number | null;
  heartRate?: number | null;
  /**
   * in a ship: heading 0..355 (the number on the ship's own instrument; what it is measured from is not confirmed, so
   * do not take it as a direction on the map), metres above ground, on the ground or not. Where on a planet is not known.
   */
  heading?: number;
  altitude?: number;
  flight?: 'landed' | 'flying';
  /** when the server received this; an older server does not say */
  liveAt?: string;
  /** in a ship: speed in m/s, hydrogen fuel 0..100 */
  speed?: number | null;
  fuel?: number | null;
};
export type MapPerson = { id: string; name: string; you?: true; /** the same value for everyone in one ship (the server's opaque ship key) */ crew?: string; via: string[]; position: MapPosition; /** only when they share live telemetry with you too */ live?: MapLive; /** admin view only: an app that is not signed in, named "Unknown" */ guest?: true };

/** A moving trip that has not reported for this long is drawn as "signal lost", and stops moving. */
export const LOST_AFTER_MS = 15_000;

export const placeOf = (pos: MapPosition): { place: Place; near: boolean } | null => {
  const hit = resolvePlace(pos.place?.id) ?? resolvePlace(pos.place?.name);
  return hit ? { place: hit.place, near: hit.match === 'area' } : null;
};

/** Plain words for where somebody is. */
export function whereText(pos: MapPosition): string {
  const at = placeOf(pos);
  if (!at) return pos.place?.name ?? 'Location not known';
  const p = at.place;
  if (p.kind === 'system' || p.kind === 'star') return `In space, ${getPlace(p.system)!.name}`;
  const up = getPlace(p.parent);
  const label = at.near ? `Near ${p.name}` : p.name;
  return up ? `${label}, ${up.name}` : label;
}

// ---- trips ----

const smooth = (f: number) => { const x = Math.max(0, Math.min(1, f)); return x * x * (3 - 2 * x); };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

/** A reading of the distance left, as seen by this page: when it was reported, and how far was left then. */
export type TripSample = { at: number; remainingM: number };
/** Between two readings (4 a second in a jump) the marker moves on at the implied speed, but never by more than this. */
export const AHEAD_MAX_MS = 1000;

/**
 * How far along a trip is right now, 0-1, or null when it is not moving or we cannot tell.
 *  - Distance known (telemetry): 1 - remaining / total. Quantum drives speed up and slow down, so time says nothing
 *    about where the ship is; between readings it moves on at the speed implied by the last two readings, never more
 *    than AHEAD_MAX_MS ahead, never past the end. ETA is only for the label.
 *  - No distance (Game.log): an estimate along the game's usual speed curve from the start and ETA, if we have one.
 *  - Joined half way (no total): null, no made-up share.
 */
export function tripProgress(t: MapTrip, now: number, prev?: TripSample | null): number | null {
  if (t.phase === 'arrived') return 1;
  if (t.joined) return null;
  const seen = Date.parse(t.updatedAt);
  if (t.totalM && t.remainingM !== undefined) {
    let left = t.remainingM;
    if (t.phase === 'travelling' && prev && prev.at < seen && prev.remainingM > left && !tripLost(t, now)) {
      const speed = (prev.remainingM - left) / (seen - prev.at); // metres per ms
      left = Math.max(0, left - speed * Math.min(AHEAD_MAX_MS, Math.max(0, now - seen)));
    }
    return clamp01(1 - left / t.totalM);
  }
  if (t.phase !== 'travelling' || t.etaSeconds === undefined) return null;
  const done = (seen - Date.parse(t.startedAt)) / 1000;
  const whole = Math.max(0.1, done + t.etaSeconds);
  const ahead = Math.min(LOST_AFTER_MS, Math.max(0, now - seen)) / 1000;
  return clamp01(smooth((done + ahead) / whole));
}
/** A position that came without a distance is an estimate, and says so. */
export const tripEstimated = (t: MapTrip): boolean => t.phase === 'travelling' && !t.joined && !(t.totalM && t.remainingM !== undefined);

export const tripLost = (t: MapTrip, now: number): boolean => t.phase === 'travelling' && now - Date.parse(t.updatedAt) > LOST_AFTER_MS;
export const secondsLeft = (t: MapTrip, now: number): number | null => (t.phase === 'travelling' && t.etaSeconds !== undefined ? Math.max(0, t.etaSeconds - Math.max(0, now - Date.parse(t.updatedAt)) / 1000) : null);

/** Destination, when it is known. After an unnamed jump, the first place seen on arrival is where it went. */
export function tripEnds(pos: MapPosition): { from: Place | null; to: Place | null } {
  const t = pos.trip;
  if (!t) return { from: null, to: null };
  const find = (r?: { id: string; name?: string }) => (r ? (resolvePlace(r.id) ?? resolvePlace(r.name))?.place ?? null : null);
  let to = find(t.to);
  if (!to && t.phase === 'arrived' && pos.placeAt && Date.parse(pos.placeAt) >= Date.parse(t.startedAt)) {
    const p = placeOf(pos)?.place ?? null;
    to = p && p.kind !== 'system' && p.kind !== 'star' ? p : null;
  }
  return { from: find(t.from), to };
}

