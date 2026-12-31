/** One of the player's own map markers as a display may see and change it: checked field by field, both ways. Pure. */

export type MarkerSpot = { name: string; system: 'stanton' | 'pyro' | 'nyx'; place?: string; body?: string; lat?: number; lon?: number; space?: { x: number; y: number; z: number } };
/** `shared`: the party or an org sees it too; a display cannot change that one. */
export type DisplayMarker = { id: string; icon?: string; spot: MarkerSpot; shared?: true };

export const MARKER_ID = /^[a-z0-9-]{8,40}$/;
/** Made by the server ("Your ship", "You died here", and the row that says these are off): not the player's to set, and not a display's to remove. */
const AUTOMATIC = /^(moments?|death)-/;
export const isMarkerId = (id: unknown): id is string => typeof id === 'string' && MARKER_ID.test(id) && !AUTOMATIC.test(id);

/** As the server takes them, known to this version of the app or not: what is left out here would be lost there. */
const PLACE = /^[A-Za-z0-9_.-]{1,64}$/;
const fin = (n: unknown, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= max;

export function readMarker(raw: any): DisplayMarker | null {
  const s = raw?.spot;
  if (!isMarkerId(raw?.id) || !s || typeof s !== 'object' || typeof s.name !== 'string' || !['stanton', 'pyro', 'nyx'].includes(s.system)) return null;
  const name = s.name.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim().slice(0, 80).trim();
  if (!name) return null;
  const spot: MarkerSpot = { name, system: s.system };
  if (typeof s.place === 'string' && PLACE.test(s.place)) spot.place = s.place;
  if (typeof s.body === 'string' && PLACE.test(s.body)) {
    spot.body = s.body;
    if (s.lat !== undefined || s.lon !== undefined) {
      if (!fin(s.lat, 90) || !fin(s.lon, 360)) return null;
      Object.assign(spot, { lat: s.lat, lon: s.lon });
    }
  }
  if (s.space && fin(s.space.x, 1e11) && fin(s.space.y, 1e11) && fin(s.space.z, 1e11)) spot.space = { x: s.space.x, y: s.space.y, z: s.space.z };
  if (!spot.place && !spot.body && !spot.space) return null;
  return { id: raw.id, spot, ...(typeof raw.icon === 'string' && /^[a-z0-9-]{1,24}$/.test(raw.icon) ? { icon: raw.icon } : {}) };
}

export const readMarkers = (list: unknown): DisplayMarker[] => (Array.isArray(list) ? list.slice(0, 200) : []).map(readMarker).filter((m): m is DisplayMarker => !!m);
