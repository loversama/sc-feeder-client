/**
 * Two moments for private markers on the map: the player's own death, and where they left their ship. Coordinates only
 * where the spot is really known, else the named site or the system. Pure.
 */
import type { LivePosition } from './carry';
import type { Vec } from './geo';

export type Spot = {
  system: 'stanton' | 'pyro' | 'nyx';
  body?: string;
  lat?: number;
  lon?: number;
  place?: string;
  space?: Vec;
};
export type Moment = {
  kind: 'death' | 'ship';
  /** How long ago, ms: the PC's clock may be wrong, the difference is not. */
  age: number;
  spot?: Spot;
  /** How far off the coordinates may be, metres. */
  error?: number;
  /** The ship left or died in, by its class. */
  ship?: string;
  /** Back in the ship: its marker goes. */
  gone?: true;
};

/** The position's ± holds the truth, so up to this it is a real spot to put a pin on, metres: a ship, and a death. */
export const MAX_MARK_ERROR = 500;
export const MAX_DEATH_ERROR = 5000;

export type MomentFacts = {
  now: number;
  position: LivePosition | null;
  /** The point itself, for a position in open space. */
  point: Vec | null;
  /** The listed place the game names just now. */
  site: { id: string; body: { id: string; system: string } } | null;
  /** 'stanton', 'pyro', 'nyx' when the game says. */
  system: string | null;
};

const SYSTEMS = ['stanton', 'pyro', 'nyx'];
const round = (x: number) => Math.round(x * 1e6) / 1e6;

function spotOf(f: MomentFacts, maxError: number): { spot: Spot; error?: number } | null {
  const p = f.position;
  const system = (p?.system || f.site?.body.system || f.system) as Spot['system'];
  if (!SYSTEMS.includes(system)) return null;
  const place = f.site?.id ?? p?.near?.id;
  if (p && p.error <= maxError) {
    const at = p.bodyId
      ? { body: p.bodyId, lat: round(p.lat), lon: round(p.lon) }
      : f.point
        ? { space: { x: Math.round(f.point.x), y: Math.round(f.point.y), z: Math.round(f.point.z) } }
        : {};
    return { spot: { system, ...at, ...(place ? { place } : {}) }, error: Math.round(p.error) };
  }
  if (f.site) return { spot: { system, body: f.site.body.id, place: f.site.id } };
  return { spot: { system, ...(p?.bodyId ? { body: p.bodyId } : {}) } };
}

export function momentOf(event: { type: string; at: string; vehicle?: { className?: string | null } }, f: MomentFacts): Moment | null {
  const age = Math.max(0, f.now - Date.parse(event.at));
  if (!Number.isFinite(age)) return null;
  if (event.type === 'vehicle_entered') return { kind: 'ship', age, gone: true };
  const kind = event.type === 'player_dead' ? 'death' : event.type === 'vehicle_exited' ? 'ship' : null;
  if (!kind) return null;
  const where = spotOf(f, kind === 'death' ? MAX_DEATH_ERROR : MAX_MARK_ERROR);
  if (!where) return null;
  const ship = event.vehicle?.className?.slice(0, 80);
  return { kind, age, ...where, ...(ship ? { ship } : {}) };
}
