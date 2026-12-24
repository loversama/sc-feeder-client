/**
 * Another player's place and quantum jump, from the map's list (GET /starmap/people, only who shares their location
 * with this viewer). Pure. The list has ids of its own, so people are matched by the name both lists show; two with
 * one name: neither. What is not in it stays absent.
 */
import { resolvePlace } from '../places';
import type { Trip, TripPlace } from './trip';

type Ref = { id: string; name?: string };
export type MapTripShared = { id: string; phase: string; from?: Ref; to?: Ref; near?: boolean; startedAt: string; updatedAt: string; etaSeconds?: number; remainingM?: number; totalM?: number; joined?: boolean };
export type MapPersonShared = { name: string; you?: boolean; position?: { place?: Ref; placeAt?: string; placeApprox?: boolean; seenAt: string; trip?: MapTripShared } };
export type PersonWhere = { place?: TripPlace & { near?: true }; trip?: Trip };
/** The distance left at one reading, for the speed at the next. */
export type JumpSample = { id: string; at: number; m: number; speed: number | null };

/** An older position says nothing about now; a jump that stopped reporting is not shown. */
export const PLACE_FRESH_MS = 60_000;
export const JUMP_FRESH_MS = 15_000;

const found = (r?: Ref) => (r ? ((resolvePlace(r.id) ?? resolvePlace(r.name))?.place ?? null) : null);
/** A place as shown: our own name for it, else the game's; an id without a name says nothing. */
export const named = (r?: Ref): TripPlace | null => {
  if (!r) return null;
  const name = found(r)?.name ?? r.name;
  return name ? { id: r.id, name } : null;
};

/** `now` is the server's clock (the list's `generatedAt`). */
export function personWhere(people: MapPersonShared[], username: string, now: number, before: JumpSample | null): { where: PersonWhere; sample: JumpSample | null } {
  const name = username.toLowerCase();
  const hits = people.filter((p) => p.name?.toLowerCase() === name);
  const pos = hits.length === 1 && !hits[0].you ? hits[0].position : undefined;
  if (!pos || now - Date.parse(pos.seenAt) > PLACE_FRESH_MS) return { where: {}, sample: null };

  const here = named(pos.place);
  const where: PersonWhere = here ? { place: { ...here, ...(pos.placeApprox ? { near: true as const } : {}) } } : {};
  const t = pos.trip;
  if (!t) return { where, sample: null };
  const updated = Date.parse(t.updatedAt);
  const travelling = t.phase === 'travelling';
  const arrived = t.phase === 'arrived';
  if (!(travelling || arrived || t.phase === 'obstructed') || (travelling && now - updated > JUMP_FRESH_MS)) return { where, sample: null };

  const left = travelling && t.remainingM !== undefined ? t.remainingM : null;
  const last = before?.id === t.id ? before : null;
  // The same reading again is no standstill: the speed stays what it was.
  const speed = left === null ? null : last && updated > last.at ? Math.max(0, (last.m - left) / ((updated - last.at) / 1000)) : (last?.speed ?? null);
  let target = named(t.to);
  // After a jump nobody named, the first real place seen on arrival is where it went.
  if (!target && arrived && pos.placeAt && Date.parse(pos.placeAt) >= Date.parse(t.startedAt)) {
    const p = found(pos.place);
    if (p && p.kind !== 'system' && p.kind !== 'star') target = named(pos.place);
  }
  const trip: Trip = {
    stage: travelling ? 'travelling' : arrived ? 'arrived' : 'interrupted',
    origin: t.joined ? null : named(t.from),
    target,
    charge: 1,
    progress: arrived ? 1 : !t.joined && t.totalM && t.remainingM !== undefined ? Math.max(0, Math.min(1, 1 - t.remainingM / t.totalM)) : null,
    eta: travelling && t.etaSeconds !== undefined ? Math.max(0, t.etaSeconds - Math.max(0, now - updated) / 1000) : null,
    distance: arrived ? 0 : left,
    speed,
    joined: !!t.joined,
    since: updated,
    ...(t.near && target ? { near: true as const } : {}),
  };
  return { where: { ...where, trip }, sample: left === null ? null : { id: t.id, at: updated, m: left, speed } };
}
