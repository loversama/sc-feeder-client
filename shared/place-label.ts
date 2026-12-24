/** How a place is written in the feed. Pure. Places themselves come from shared/places (one list, also on the website). */
import { getPlace, resolvePlace } from './places';
import type { Place } from './places';

export type PlaceLabel = {
  /** "New Babbage", "MIC-L1 Shallow Frontier Station", "Cellin" */
  name: string;
  /** Where that is: "microTech", "Crusader" */
  within?: string;
  /** "New Babbage, microTech"; "Near Cellin" when only the area is known. */
  text: string;
  /** Map id, when we have one. */
  id?: string;
};

const PLANET_CODE = ['', 'HUR', 'CRU', 'ARC', 'MIC'];

const nameOf = (p: Place) => (p.kind === 'lagrange' && p.designation && p.name !== p.designation ? `${p.designation} ${p.name}` : p.name);

/** undefined when the text does not name a place (an entity id, an interior, a ship). Never a guess. */
export function placeLabel(raw: string | undefined | null): PlaceLabel | undefined {
  const s = (raw ?? '').trim();
  if (!s || /^(unknown|invalid_location_id)$/i.test(s)) return undefined;
  // Zone ids of a Lagrange point ("OOC_Stanton4_L1") are the space around its station, not the station.
  const point = /^(?:OOC_)?Stanton_?([1-4])(?:_[A-Za-z]+)?_L([1-5])$/i.exec(s);
  // A part of a city names the city first: "levski_all-001", "levski_v2_refindeck".
  const city = /^(levski|lorville|orison|area18|newbabbage|grimhex)_/i.exec(s);
  const hit = resolvePlace(point ? `${PLANET_CODE[Number(point[1])]}-L${point[2]}` : s) ?? (city ? resolvePlace(city[1]) : null);
  if (!hit) return undefined;
  const near = !!point || hit.match === 'area';
  const name = nameOf(hit.place);
  const parent = getPlace(hit.place.parent);
  const within = hit.place.kind !== 'lagrange' && hit.place.kind !== 'planet' && parent && parent.kind !== 'star' ? parent.name : undefined;
  return { name, within, text: near ? `Near ${name}` : within ? `${name}, ${within}` : name, id: hit.place.id };
}

/** Shop codes: "SCShop_Centermass_NewBabbage" -> { shop: "Centermass", at: "New Babbage" } */
const SHOP_PLACES: Array<[RegExp, string]> = [
  [/_?New_?Bab(bage)?(?=_|-|$)/i, 'New Babbage'], [/_?Area_?18/i, 'Area18'], [/_?Lorville/i, 'Lorville'], [/_?Orison/i, 'Orison'], [/_?Levski/i, 'Levski'],
  [/_?Grim_?HEX/i, 'GrimHEX'], [/_?Pyro_?(RStop|Rest_?Stop|Station)/i, 'Pyro station'], [/_?(RStop|Rest_?Stop)/i, 'rest stop'], [/_?IAE(_Tobin(_ExpoHall(_Lobby)?)?)?/i, 'IAE'],
];
const SHOP_WORDS: Record<string, string> = { drlct: 'Derelict', stmnt: 'Settlement', fpsitems: 'FPS Items', kelto: 'Kel-To', cordrys: "Cordry's", teachs: "Teach's", nyxnax: 'Nyx Nax', astroarmada: 'Astro Armada', rund: '', rundown: '',
  // the expo's booths are named by maker code
  aegs: 'Aegis', anvl: 'Anvil', aopoa: 'Aopoa', argo: 'Argo', banu: 'Banu', cnou: 'C.O.', crus: 'Crusader', drak: 'Drake', espr: 'Esperia', gama: 'Gatac', grin: 'Greycat', krig: 'Kruger', misc: 'MISC', mrai: 'Mirai', orig: 'Origin', rsi: 'RSI', tmbl: 'Tumbril' };

export function shopLabel(raw: string | undefined | null): { shop: string; at?: string; text: string } {
  let s = (raw ?? '').trim().replace(/^SCShop_/i, '').replace(/[-_]\d+$/, '');
  let at: string | undefined;
  for (const [re, name] of SHOP_PLACES) {
    if (re.test(s)) { s = s.replace(re, ''); at = name; break; }
  }
  const shop = s
    .split('_')
    .filter((w) => w && !/^\d+$/.test(w) && !/^(s|h|a|lt|sm|lobby|interior)$/i.test(w))
    .map((w) => SHOP_WORDS[w.toLowerCase()] ?? w.replace(/([a-z])([A-Z])/g, '$1 $2'))
    .filter(Boolean)
    .join(' ')
    .trim() || 'Shop';
  return { shop, at, text: at ? `${shop}, ${at}` : shop };
}
