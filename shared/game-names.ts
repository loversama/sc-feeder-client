/**
 * The game's internal names in texts people read. One place: a ship's maker code is taken out, and a place
 * id we know no name for is left out, never shown raw. Ship, item and place names we do know come from
 * item-names.ts and places/.
 */

import { codeWords, isRoomCode } from './places/resolve';

/** Maker codes that are never a word of their own. RSI, MISC, Argo and Banu are also how those makers are written, so they stay. */
const MAKER_CODE = /\b(?:AEGS|ANVL|CNOU|CRUS|DRAK|ESPR|GAMA|GRIN|KRIG|MRAI|ORIG|TMBL|VNCL|XIAN|XNAA)[_ ](?=[A-Z0-9])|\b(?:RSI|MISC|ARGO|BANU)_(?=[A-Z0-9])/g;

/** "GAMA Syulen" -> "Syulen", "RSI_Galaxy" -> "Galaxy". */
export const withoutMakerCodes = (text: string): string => text.replace(MAKER_CODE, '');

/** Quantum markers whose kind the id says. */
const MARKERS: Array<[RegExp, string]> = [
  [/^PartyMemberMarker/i, 'a party member'],
  [/^MISSION[_ ]QT[_ ]/i, 'a mission marker'],
];
/** Ids that name nothing a player would know. */
const NO_NAME = /Marker[_ ]?\d|^NavPoint[_ ]|^LOC[_ ]|^RR[_ ]|[A-Z]{4,}-[A-Z]{4,}|AsteroidClusterBase|[_ ]Dungeon[_ ]/i;

/**
 * A place or quantum target that our place list does not know: its shown words, or undefined when the text
 * is an internal id and there is nothing to say.
 */
export function shownPlace(raw: string): string | undefined {
  const marker = MARKERS.find(([re]) => re.test(raw));
  if (marker) return marker[1];
  const words = codeWords(raw);
  if (words) return words;
  if (NO_NAME.test(raw) || isRoomCode(raw)) return undefined;
  return raw.replace(/_/g, ' ').trim() || undefined;
}

/** A capital for every word, but "People's" keeps its small s. */
export const capitalised = (s: string): string => s.replace(/(?<!['’])\b\w/g, (c) => c.toUpperCase());
