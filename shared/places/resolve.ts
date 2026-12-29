// Copy of the website's utils/places/resolve.ts (1caaa47), the one list behind /map. Change it there, then copy it here.
import { PLACES, type Place } from './data';

/**
 * One way to identify a place. Give it whatever you hold (our id, a telemetry id, a Game.log id, a name, or the text
 * stored in game_event.location) and it answers with the place on the map, or null.
 *
 *  - match 'exact': it IS that place.
 *  - match 'area':  the id is for something smaller that we do not list (a cave, a wreck, a mission site) but it names
 *    the planet or moon it is on. Say "near microTech", never "at microTech".
 *
 * It never guesses: bare entity numbers, interiors and ambiguous gateway names resolve to null.
 */
export type PlaceMatch = { place: Place; match: 'exact' | 'area' };

const key = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^ooc[_\s]/, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');

const byId = new Map(PLACES.map((p) => [p.id, p]));
const childrenOf = new Map<string, Place[]>();
const index = new Map<string, Place | null>(); // null = the key means more than one place

function add(k: string, p: Place) {
  if (!k) return;
  const had = index.get(k);
  if (had === undefined) index.set(k, p);
  else if (had !== p) index.set(k, null);
}

for (const p of PLACES) if (p.parent) childrenOf.set(p.parent, [...(childrenOf.get(p.parent) ?? []), p]);
// A star shares its name with its system: the name means the system, the star only answers to its own id and alias.
for (const p of PLACES) for (const a of [p.id, ...(p.kind === 'star' ? [] : [p.name]), ...(p.aliases ?? [])]) add(key(a), p);

let revision = 0;
/** Goes up whenever places are added: what was written from the list can be written again. */
export const placesRevision = (): number => revision;

/**
 * Places and names the server learned after this list was built (shared/places/learned.ts, from the server's
 * /api/places/learned). Same as the website's registerPlaces. Never changes what an existing key means: a new place is
 * only added under ids and names no place has yet.
 */
export function registerPlaces(places: readonly Place[], names: Readonly<Record<string, string>> = {}): void {
  revision++;
  const setIfFree = (k: string, p: Place) => { if (k && !index.has(k)) index.set(k, p); };
  for (const p of places) {
    if (byId.has(p.id)) continue;
    byId.set(p.id, p);
    PLACES.push(p);
    if (p.parent) childrenOf.set(p.parent, [...(childrenOf.get(p.parent) ?? []), p]);
    for (const a of [p.id, p.name, ...(p.aliases ?? [])]) setIfFree(key(a), p);
  }
  for (const [name, id] of Object.entries(names)) {
    const p = byId.get(id);
    if (p) setIfFree(key(name), p);
  }
}

export const getPlace = (id: string | null | undefined): Place | null => (id ? byId.get(id) ?? null : null);
export const childPlaces = (id: string): Place[] => childrenOf.get(id) ?? [];

/** The place and everything above it, outermost first: Stanton, microTech, New Babbage. */
export function placePath(place: Place): Place[] {
  const out: Place[] = [];
  for (let p: Place | null = place; p; p = getPlace(p.parent)) out.unshift(p);
  return out;
}

const exact = (s: string): Place | null => index.get(key(s)) ?? null;

/** The game's name for a room, hangar, container or ship: nothing to show unless resolvePlace knows which place it is. */
export const isRoomCode = (raw: string): boolean => /^(?:hangar[_ ]|objectcontainer|reststop[_ ]|rs[_ ](?:int|ext|entry|comm)|dealership[_ ])|[_ ]\d{9,}$/i.test(raw.trim());

export function resolvePlace(raw: unknown): PlaceMatch | null {
  if (typeof raw !== 'string') return null;
  let s = raw.trim().slice(0, 200);
  if (!s || /^\d+$/.test(s)) return null;
  // "Stanton > microTech > New Babbage": the last part is the place, the ones before it are where it is.
  const parts = s.split('>').map((x) => x.trim()).filter(Boolean);
  if (parts.length > 1) {
    for (let i = parts.length - 1; i >= 0; i--) {
      const hit = resolvePlace(parts[i]);
      if (hit) return i === parts.length - 1 ? hit : { place: hit.place, match: 'area' };
    }
    return null;
  }
  // Our zone tables append rounded coordinates to some ids: microtech_22462085_37185745, hur-l1_11565411_0
  s = s.replace(/_\d{4,}_\d+$/, '');
  let p = exact(s);
  if (p) return { place: p, match: 'exact' };
  // "Levski (Nyx)", "HDMS-Edmond (PB)"
  const noParen = s.replace(/\s*\([^)]*\)\s*$/, '');
  if (noParen !== s && (p = exact(noParen))) return { place: p, match: 'exact' };
  // Nyx's asteroid bases without a name ("AsteroidClusterBase_Nyx_Social_Keeger_002"): the belt, or just the system.
  if (/^asteroidcluster(base)?[_ ]nyx[_ ]/i.test(s) && (p = exact(/keeger/i.test(s) ? 'keeger-belt' : 'nyx'))) return { place: p, match: 'area' };
  // A rest stop's inside is called by its planet's low orbit ("rs_ext_cru-leo1"), a city's hangar by the city.
  const stop = /^rs_(?:int|ext|entry|comm)_(hur|cru|arc|mic|p\d)-?leo\d*(?:_ruinstation)?$/i.exec(s);
  if (stop && (p = exact(`RR ${stop[1].toUpperCase()} LEO`))) return { place: p, match: 'exact' };
  const hangar = /^hangar_[a-z]+_(newbabbage|lorville|area18|orison|levski)_\d+$/i.exec(s);
  if (hangar && (p = exact(hangar[1]))) return { place: p, match: 'exact' };
  // Something on or near a body: Stanton4_rock01_..., rl_stanton1a_acidic01_..., ab_mine_stanton4_med_006
  const body = /(?:^|[^a-z])(stanton|pyro|nyx)_?([1-6])_?([a-f])?(?![a-z0-9])/i.exec(s);
  if (body && (p = exact(`${body[1]}${body[2]}${body[3] ?? ''}`))) return { place: p, match: 'area' };
  return null;
}

/** Address of the place on the map, or null when we cannot put it there (then show plain text, not a link). */
export function placeLink(raw: unknown): string | null {
  const hit = resolvePlace(raw);
  return hit ? `/map?location=${encodeURIComponent(hit.place.id)}` : null;
}

/** Search box: names, designations and codes. Best first. */
export function searchPlaces(query: string, limit = 12): Place[] {
  const q = key(query);
  if (!q) return [];
  const scored: Array<[number, Place]> = [];
  for (const p of PLACES) {
    if (p.kind === 'star') continue;
    let best = 99;
    const names = [p.name, p.designation ?? '', ...(p.kind === 'lagrange' || p.kind === 'gateway' ? p.aliases ?? [] : [])];
    names.forEach((n, i) => {
      const k = key(n);
      if (!k) return;
      const at = k.indexOf(q);
      if (at < 0) return;
      const word = n.toLowerCase().split(/[^a-z0-9]+/).some((w) => w && q.startsWith(w.slice(0, q.length)) );
      best = Math.min(best, (k === q ? 0 : at === 0 ? 2 : word ? 4 : 6) + (i ? 1 : 0));
    });
    if (best < 99) scored.push([best + kindRank[p.kind] / 100, p]);
  }
  return scored.sort((a, b) => a[0] - b[0] || a[1].name.localeCompare(b[1].name)).slice(0, limit).map((x) => x[1]);
}
const kindRank: Record<Place['kind'], number> = { system: 0, planet: 1, city: 2, station: 3, moon: 4, gateway: 5, lagrange: 6, belt: 7, asteroid: 8, outpost: 9, star: 10 };

/** Internal codes that say in themselves what the place is: only that is said, nothing is guessed. */
const CODE_WORDS: ReadonlyArray<[RegExp, string]> = [
  [/^hangar_[a-z]+_reststop_pyro_\d+$/i, 'Hangar, rest stop in Pyro'],
  [/^hangar_[a-z]+_reststop_\d+$/i, 'Hangar, rest stop'],
  [/^reststop_cargo_occu_\d+$/i, 'Cargo area, rest stop'],
  [/^aegs_idris_[mp]_\d+$/i, 'Aegis Idris'],
  [/^dealership_rundown_\d+$/i, 'Dealership'],
];
export const codeWords = (raw: string): string | undefined => CODE_WORDS.find(([re]) => re.test(raw.trim()))?.[1];
