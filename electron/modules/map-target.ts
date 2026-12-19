/**
 * The place the next opening of the Map section should show. A link in the feed sets it; whichever module builds
 * the map's address adds it. It only lives for the seconds it takes to open, so a later click on Map is plain.
 */
const VALID_MS = 5000;
let target: { id: string; at: number } | null = null;

export function setMapTarget(id: unknown): boolean {
  if (typeof id !== 'string' || !/^[\w .'()-]{1,100}$/.test(id)) return false;
  target = { id, at: Date.now() };
  return true;
}

/** "&location=new-babbage", or "" when the section is not the map or nothing asked for a place. */
export const mapPlaceParam = (section: string | undefined): string =>
  section === 'map' && target && Date.now() - target.at < VALID_MS ? `&location=${encodeURIComponent(target.id)}` : '';
