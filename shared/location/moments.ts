/**
 * Where the player was at two moments, their own death and leaving their ship, for private markers on the map. Only
 * where the spot is really known. Pure.
 */
import type { LivePosition } from './carry';
import type { Vec } from './geo';

export type MomentKind = 'death' | 'ship';

export type MarkedMoment = {
  kind: MomentKind;
  /** ISO, when it happened. */
  at: string;
  system: string;
  /** At a planet or moon: its id with lat, lon (degrees) and alt (metres). */
  body?: string;
  lat?: number;
  lon?: number;
  alt?: number;
  /** Else a point of the system, metres. */
  space?: Vec;
  /** How far off the spot may be, metres. */
  error: number;
  /** Nearest listed place. */
  place?: string;
  /** The ship left or died in, by its class. */
  ship?: string;
};

/** Looser than this is no spot to put a pin on, metres. */
export const MAX_MARK_ERROR = 5000;

const KINDS: Record<string, MomentKind> = { player_dead: 'death', vehicle_exited: 'ship' };

export function momentOf(
  event: { type: string; at: string; vehicle?: { className?: string | null } },
  position: LivePosition | null,
  point: Vec | null,
): MarkedMoment | null {
  const kind = KINDS[event.type];
  if (!kind || !position || position.error > MAX_MARK_ERROR) return null;
  if (!['stanton', 'pyro', 'nyx'].includes(position.system)) return null;
  const where = position.bodyId
    ? { body: position.bodyId, lat: Math.round(position.lat * 1e6) / 1e6, lon: Math.round(position.lon * 1e6) / 1e6, alt: Math.round(position.height) }
    : point
      ? { space: { x: Math.round(point.x), y: Math.round(point.y), z: Math.round(point.z) } }
      : null;
  if (!where) return null;
  const ship = event.vehicle?.className;
  return { kind, at: event.at, system: position.system, ...where, error: Math.round(position.error), ...(position.near ? { place: position.near.id } : {}), ...(ship ? { ship } : {}) };
}
