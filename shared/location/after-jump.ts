/**
 * Where the player stands once a jump is over: at what it was worked out to go to, else at the spot the start, the
 * heading and the length give, else (null) at the last position before it. Never somewhere above the planet. Pure.
 */
import { bodyById, step } from './geo';
import { MAX_LENGTH, MAX_START_ERROR, pointAlong, type Arrival, type JumpLine, type JumpReading, type Point } from './jump-target';

export type Spot = Point & { bodyId: string; error: number };
/** 'last' is the position before the jump, kept by location-service.ts itself. */
export type PlaceKind = 'target' | 'fork' | 'worked-out' | 'last';
export type AfterSpot = { spot: Spot; kind: Exclude<PlaceKind, 'last'>; near?: string[] };

/** The heights a jump round a body is flown at (the usual one, and the highest), metres. */
const ARC_USUAL_M = 75_000, ARC_TOP_M = 100_000;
/** Of the length: how far off a spot from compass and length alone may be. */
const WORKED_SHARE = 0.08;
/** The compass counts as the course at the start only this early in the jump: it turns along the way. */
const HEADING_UNTIL = 0.2;
/** Where a broken-off jump stopped, on the line to its target. */
const BROKEN_ERROR = 20_000;

export class AfterJump {
  #start: { bodyId: string; lat: number; lon: number; height: number; error: number } | null = null;
  #jump: { heading: number | null; length: number | null; line: JumpLine | null } | null = null;

  /** Dead, or another server: a jump from here on starts from nothing seen before. */
  reset(): void {
    this.#start = this.#jump = null;
  }

  /** Every tick, after JumpWatch. 'left': the jump goes further than round this body, so nothing of it is kept. */
  step(r: JumpReading, arrived: Arrival | null, line: JumpLine | null): AfterSpot | 'left' | null {
    if (r.stage === 'travelling') {
      const jump = (this.#jump ??= { heading: null, length: null, line: null });
      jump.line = line;
      if (jump.heading === null && r.progress !== null && r.progress < HEADING_UNTIL) jump.heading = r.heading;
      if (jump.length === null && r.progress !== null && r.distance !== null && r.progress < 0.9) {
        jump.length = r.distance / (1 - r.progress);
      }
      const body = this.#start ? bodyById(this.#start.bodyId) : null;
      return body && jump.length !== null && jump.length > Math.max(MAX_LENGTH, Math.PI * (body.radius + ARC_TOP_M)) ? 'left' : null;
    }
    const jump = this.#jump, start = this.#start;
    this.#jump = null;
    const p = r.position;
    if (p) this.#start = p.bodyId ? { bodyId: p.bodyId, lat: p.lat, lon: p.lon, height: p.height, error: p.error } : null;
    if (!jump) return null;
    if (arrived?.spot) return { spot: { ...arrived.spot, bodyId: arrived.bodyId }, kind: arrived.names.length > 1 || arrived.near ? 'fork' : 'target', near: arrived.names };
    const body = start ? bodyById(start.bodyId) : null;
    if (!body || !start) return null;
    if (r.stage === 'arrived') {
      const { heading, length } = jump;
      if (heading === null || length === null || start.error > MAX_START_ERROR) return null;
      const ground = (length * body.radius) / (body.radius + ARC_USUAL_M);
      if (ground / body.radius > Math.PI * 0.85) return null;
      const height = typeof r.altitude === 'number' && r.altitude >= 0 && r.altitude < ARC_USUAL_M ? r.altitude : start.height;
      return { spot: { ...step(start, heading, ground, body.radius), height, bodyId: body.id, error: Math.round(start.error + WORKED_SHARE * length) }, kind: 'worked-out' };
    }
    const l = jump.line;
    if (!l || l.to.length !== 1) return null;
    const to = l.to[0]!;
    return { spot: { ...pointAlong(l.from, to, l.progress), height: l.from.height, bodyId: l.bodyId, error: BROKEN_ERROR }, kind: 'worked-out' };
  }
}
