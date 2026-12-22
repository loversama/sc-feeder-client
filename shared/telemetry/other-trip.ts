/**
 * Another player's quantum jump, from the star map's people list (GET /starmap/people), in the same shape as your
 * own trip so the same panels draw both. Only what they share is in that list. Nothing is guessed: no destination
 * from the server stays unknown, and a jump we did not see from its start has no share of the way.
 */
import { resolvePlace } from '../places';
import type { Trip, TripPlace, TripStage } from './trip';

type Ref = { id: string; name?: string };
/** The server's MapTrip (position.trip). */
export type SharedJump = {
  id: string;
  phase: 'planned' | 'travelling' | 'arrived' | 'obstructed' | 'cancelled';
  from?: Ref;
  to?: Ref;
  /** The destination is only worked out as far as the planet or moon. */
  near?: true;
  startedAt: string;
  updatedAt: string;
  etaSeconds?: number;
  remainingM?: number;
  totalM?: number;
  joined?: true;
};
/** `speed` comes from two readings of the distance left; `since` is when this stage was first seen. */
export type JumpMemory = { jump: SharedJump; speed: number | null; since: number };

const STAGE: Partial<Record<SharedJump['phase'], TripStage>> = { travelling: 'travelling', arrived: 'arrived', obstructed: 'interrupted' };
/** A telemetry reading older than this says nothing about the speed now. */
const STALE_MS = 15_000;

export function stepJump(prev: JumpMemory | null, jump: SharedJump | null, now: number): JumpMemory | null {
  if (!jump || !STAGE[jump.phase]) return null;
  const was = prev?.jump.id === jump.id ? prev : null;
  let speed = was?.speed ?? null;
  if (was && jump.updatedAt !== was.jump.updatedAt && was.jump.remainingM !== undefined && jump.remainingM !== undefined) {
    const dt = (Date.parse(jump.updatedAt) - Date.parse(was.jump.updatedAt)) / 1000;
    if (dt > 0 && jump.remainingM < was.jump.remainingM) speed = (was.jump.remainingM - jump.remainingM) / dt;
  }
  return { jump, speed, since: was && was.jump.phase === jump.phase ? was.since : now };
}

function place(r: Ref | undefined, near = false): TripPlace | null {
  if (!r) return null;
  const hit = resolvePlace(r.id) ?? resolvePlace(r.name);
  const name = hit?.place.name ?? r.name;
  if (!name) return null;
  return { id: r.id, name: near || hit?.match === 'area' ? `near ${name}` : name };
}

export function otherTrip(m: JumpMemory | null, now: number): Trip | null {
  if (!m) return null;
  const t = m.jump;
  const stage = STAGE[t.phase]!;
  const moving = stage === 'travelling';
  const age = Math.max(0, now - Date.parse(t.updatedAt));
  const progress = stage === 'arrived' ? 1 : t.joined || !t.totalM || t.remainingM === undefined ? null : Math.max(0, Math.min(1, 1 - t.remainingM / t.totalM));
  return {
    stage,
    origin: t.joined ? null : place(t.from),
    target: place(t.to, !!t.near),
    charge: 1,
    progress,
    eta: moving && t.etaSeconds !== undefined ? Math.max(0, t.etaSeconds - age / 1000) : null,
    distance: stage === 'arrived' ? 0 : (t.remainingM ?? null),
    speed: moving && age < STALE_MS ? m.speed : null,
    joined: !!t.joined,
    since: m.since,
  };
}
