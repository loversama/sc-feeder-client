/**
 * Places the server learned after this app was built (server: src/places, GET /api/places/learned): new places an admin
 * approved, and game names that mean a place. Same rules as the website's utils/places/learned.ts. The main process
 * fetches and caches the list (electron/modules/learned-places.ts); every window adds it to its own copy of the place
 * list and resolver. It carries no counts, dates or players. A learned place has no position: listed, never drawn.
 */
import { registerPlaces } from './resolve';
import { getPlace, type Place, type PlaceKind } from './index';

export interface LearnedPlacesView {
  places: Array<{ id: string; name: string; kind: string | null; system: string | null; parent: string | null; source?: string | null }>;
  names: Record<string, string>;
}

const KIND: Record<string, PlaceKind> = {
  city: 'city', station: 'station', lagrange: 'lagrange', gateway: 'gateway', moon: 'moon', planet: 'planet', belt: 'belt',
  outpost: 'outpost', 'asteroid base': 'outpost', other: 'outpost',
};

/** The view as places of ours. Places in a system we do not list are left out. */
export function learnedAsPlaces(view: LearnedPlacesView | null | undefined): Place[] {
  const list = Array.isArray(view?.places) ? view!.places : [];
  return list.flatMap((p) => {
    const system = String(p?.system ?? '').toLowerCase();
    if (!p?.id || !p.name || typeof p.id !== 'string' || typeof p.name !== 'string' || !getPlace(system)) return [];
    const parent = p.parent && getPlace(p.parent) ? p.parent : system;
    const place: Place = { id: p.id, name: p.name, kind: KIND[p.kind ?? ''] ?? 'outpost', system, parent, unplaced: true };
    if (p.kind === 'asteroid base') place.designation = 'Asteroid base';
    return [place];
  });
}

/** True when it looks like what the server sends; anything else is ignored. */
export const isLearnedView = (v: unknown): v is LearnedPlacesView =>
  !!v && typeof v === 'object' && Array.isArray((v as LearnedPlacesView).places) && !!(v as LearnedPlacesView).names && typeof (v as LearnedPlacesView).names === 'object';

export function applyLearnedPlaces(view: unknown): void {
  if (!isLearnedView(view)) return;
  const names = Object.fromEntries(Object.entries(view.names).filter(([k, v]) => typeof k === 'string' && typeof v === 'string'));
  registerPlaces(learnedAsPlaces(view), names);
}
