/**
 * The player's own map markers ("Your ship" and "You died here" too), as the account's list comes from the server,
 * placed the way the compass needs them. Pure.
 */
import { SURFACE_PLACES } from './data';
import { bodyById, placeHeight, type Vec } from './geo';

export type OwnMarker = {
  key: string;
  name: string;
  system: string;
  /** On a planet or moon (then lat, lon, height), else a point in the system. */
  bodyId: string | null;
  lat: number;
  lon: number;
  height: number;
  space?: Vec;
  /** When an automatic one goes away. */
  until?: number;
};

/** The same million miles as on the map. */
export const NEAR_M = 1_609_344_000;
/** An automatic marker lasts a day. */
const DAY_MS = 24 * 3_600_000;

const num = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? x : null);

function placed(id: unknown, name: unknown, spot: any): OwnMarker | null {
  if (typeof id !== 'string' || typeof name !== 'string' || !spot || typeof spot.system !== 'string') return null;
  const label = name.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 80);
  if (!label) return null;
  const at = { key: `marker:${id}`, name: label, system: spot.system as string };
  const lat = num(spot.lat), lon = num(spot.lon);
  if (typeof spot.body === 'string' && bodyById(spot.body) && lat !== null && lon !== null) return { ...at, bodyId: spot.body, lat, lon, height: placeHeight(spot.place) ?? 0 };
  const x = num(spot.space?.x), y = num(spot.space?.y), z = num(spot.space?.z);
  if (x !== null && y !== null && z !== null) return { ...at, bodyId: null, lat: 0, lon: 0, height: 0, space: { x, y, z } };
  // one of our places, by its id alone
  const row = SURFACE_PLACES.find(([place]) => place === spot.place);
  if (!row) return null;
  const [, , on, plat, plon, fromCentre, ground] = row;
  const body = bodyById(on);
  return body ? { ...at, bodyId: on, lat: plat, lon: plon, height: fromCentre ? fromCentre - body.radius : (ground ?? 0) } : null;
}

/** What `starmap/markers/sync` answers; anything that cannot be placed is left out. */
export function ownMarkers(answer: unknown, now: number): OwnMarker[] {
  const a = (answer ?? {}) as { markers?: unknown; moments?: unknown };
  const kept = (Array.isArray(a.markers) ? a.markers : []).map((m: any) => placed(m?.id, m?.spot?.name, m?.spot));
  const auto = (Array.isArray(a.moments) ? a.moments : []).map((m: any) => {
    const age = num(m?.age);
    if (age === null || age >= DAY_MS || (m.kind !== 'death' && m.kind !== 'ship')) return null;
    const one = placed(m.id, m.kind === 'death' ? 'You died here' : 'Your ship', m.spot);
    return one && { ...one, until: now + DAY_MS - age };
  });
  return [...auto, ...kept].filter((m): m is OwnMarker => !!m);
}

const rows = (x: unknown, most: number): any[] => (Array.isArray(x) ? x.slice(0, most) : []);
const sharedRow = (id: string, m: any) => placed(id, m?.spot?.name, m?.spot);

/** What `starmap/markers/shared` answers: what others share with the player, placed like the own ones. */
export function sharedMarkers(answer: unknown): OwnMarker[] {
  return rows((answer as { shared?: unknown } | null)?.shared, 1000)
    .map((m) => (typeof m?.ref === 'string' && /^[a-f0-9]{8,38}$/.test(m.ref) ? sharedRow(`s-${m.ref}`, m) : null))
    .filter((m): m is OwnMarker => !!m);
}

/**
 * What the app's own Map page hands over the moment its list changes. Another account's list, or anything that is no
 * list, is refused; `shared` is left out by a page that does not know it yet.
 */
export function handedMarkers(raw: unknown, owner: string): { own: OwnMarker[]; shared?: OwnMarker[] } | null {
  const a = (raw ?? {}) as { owner?: unknown; markers?: unknown; shared?: unknown };
  if (!owner || a.owner !== owner || !Array.isArray(a.markers)) return null;
  const own = rows(a.markers, 200).map((m) => placed(m?.id, m?.spot?.name, m?.spot)).filter((m): m is OwnMarker => !!m);
  if (!Array.isArray(a.shared)) return { own };
  const shared = rows(a.shared, 1000)
    .map((m) => (typeof m?.id === 'string' && /^s-[a-f0-9]{8,38}$/.test(m.id) ? sharedRow(m.id, m) : null))
    .filter((m): m is OwnMarker => !!m);
  return { own, shared };
}
