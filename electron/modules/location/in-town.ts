/**
 * Is the player in a station or city? There a reading is not asked for again on foot. An armistice zone alone does not
 * say so: many outposts have one. This stays on this PC. No Electron import.
 */
import { resolvePlace } from '../../../shared/places';

const TOWNS = new Set(['city', 'station', 'gateway', 'lagrange']);

export function inTown(where: { armistice: boolean; path: Array<{ id: string; name: string }> } | null | undefined): boolean {
  if (!where?.armistice) return false;
  return where.path.some((p) => TOWNS.has((resolvePlace(p.id) ?? resolvePlace(p.name))?.place.kind ?? ''));
}
