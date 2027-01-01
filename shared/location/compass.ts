/** The compass strip: what stands where for a given heading. Pure, no imports beyond the sums. */
import { mod, wrap180 } from './geo';
import { farText } from './route-words';
import { elText, type Scale } from './space';

/** Degrees of the circle the strip shows. */
export const VIEW_DEG = 120;

export type CompassMarker = {
  key: string;
  label: string;
  /** Compass degrees from you to it. */
  bearing: number;
  /** Metres. */
  distance: number;
  /** `planet`, `moon` and `gate` are the background: what is in the sky. */
  kind: 'party' | 'org' | 'mission' | 'place' | 'route' | 'marker' | 'planet' | 'moon' | 'gate';
  /** One of the two positions is an estimate. */
  approx?: boolean;
  /** No news for a while: drawn grey. */
  stale?: boolean;
  /** Others standing on the same spot of the strip, drawn as this one. */
  more?: number;
  /** In the list: the compass direction to it, where there is a north. */
  dir?: string;
  /** In open space: degrees above or below the view, only where that is much; and behind the view. */
  el?: number;
  behind?: boolean;
};

/**
 * What the strip's heading is: where the nose points, the way walked (from position readings), or nothing: then the
 * strip rests with N in the middle and the people stand in a list under it.
 * In open space: where the camera looks, or, as an estimate, the way of movement. No N, E, S, W there: numbers
 * counted from the star. A mark's `bearing` is then `heading` plus how far right of the middle it is seen.
 */
export type StripKind = 'nose' | 'walked' | 'space' | 'course' | 'none';

export const inSpace = (strip: StripKind | undefined) => strip === 'space' || strip === 'course';

/** What the window is sent. `more`: people left out. */
/** `ship`: a `walked` strip before the first walked direction shows where the ship faced. */
/** `seen`: a `nose` strip turned by where the camera looks. */
export type CompassState = { strip: StripKind; heading: number; markers: CompassMarker[]; more: number; ship?: boolean; seen?: boolean;
  /** On foot between two readings of the screen: the direction shown is the last one, not the present one. */
  held?: boolean;
  /** Names and distances alone, with no strip: open space with no view and no way of movement. */
  list?: boolean;
  /** In open space: which way the numbers run, and where the star is seen (`bearing` as a mark's). */
  scale?: Scale;
  sun?: { bearing: number; el: number } | null;
  /** So near that its rounded position says no way there: how far, and nothing about where. */
  here?: { key: string; label: string; kind: CompassMarker['kind']; distance: number }[];
};

export const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const cardinal = (deg: number) => CARDINALS[Math.round(mod(deg, 360) / 45) % 8];

/** Everybody of the party has a mark; of the org and of your map markers at most the nearest this many. */
export const ORG_MAX = 5;
export const OWN_MAX = 5;
/** Rows of the list that stands where there is no strip. */
export const LIST_MAX = 7;
/** Mission goals at once, nearest first; people and the route's target come before them. */
export const GOALS_MAX = 3;
/** Who gets room first. */
export const KIND_RANK: Record<CompassMarker['kind'], number> = { route: 0, party: 1, org: 2, mission: 3, marker: 4, planet: 5, moon: 5, gate: 5, place: 6 };
export const isBackground = (kind: CompassMarker['kind']) => kind === 'planet' || kind === 'moon' || kind === 'gate';

export type Tick = { deg: number; x: number; label: string; major: boolean };
/**
 * `x`: where the diamond stands. `row`: the line its words go on, so that none lie over each other; -1 = no room, the
 * diamond alone. `name` is whole where there is room, else shortened.
 */
export type Placed = CompassMarker & { x: number; off: -1 | 0 | 1; text: string; name: string; row: number };

const NAMES: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

/** x: 0 = left edge, 1 = right edge, 0.5 = straight ahead. */
export function ticks(heading: number, view = VIEW_DEG, space?: Scale): Tick[] {
  const out: Tick[] = [];
  const from = Math.ceil((heading - view / 2) / 5) * 5;
  for (let d = from; d <= heading + view / 2; d += 5) {
    const at = mod(d, 360);
    // in space: numbers only, counted the way they run; none beside the middle when the view lies on its side
    const label = space === 0 ? '' : ((space === undefined ? NAMES[at] : undefined) ?? (at % 15 === 0 ? String(at) : ''));
    out.push({ deg: at, x: 0.5 + ((d - heading) * (space || 1)) / view, label, major: at % 45 === 0 });
  }
  return out;
}

export const distanceText = farText;

/** The distance as it is written: "~" when one of the positions is an estimate or old. In space with up, down, behind. */
export const markerFar = (m: CompassMarker) => [`${m.approx || m.stale ? '~' : ''}${farText(m.distance)}`, m.behind ? 'behind' : '', elText(m.el)].filter(Boolean).join(' ');

/** The strip is this wide in pixels, and a letter of its small type about this. */
export const STRIP_PX = 520;
const LETTER_PX = 6.4;
const NAME_MAX = 20;
const WHOLE_NAME_MAX = 32;
export const ROWS = 3;
/** Diamonds nearer to each other than this many pixels are one. */
export const JOIN_PX = 12;
/** A mark without room for its words is counted to a named one no farther than this. */
const CROWD_PX = 90;
/** Words in one row keep this far apart. */
const WORD_GAP = 4 / STRIP_PX;
/** A person's name is not cut shorter than this. */
const NAME_MIN = 9;

/** Shortened at a word; only a single word that is too long is cut inside. */
export function shortName(label: string, max = NAME_MAX): string {
  if (label.length <= max) return label;
  const words = label.split(' ');
  let out = words.shift()!;
  while (words.length && out.length + 1 + words[0].length <= max) out += ` ${words.shift()}`;
  return out.length <= max ? out : `${out.slice(0, max - 1)}\u2026`;
}

/** A person's name, cut in the middle so that its start and its end both stay. */
export function cutName(name: string, max: number): string {
  if (name.length <= max) return name;
  const end = Math.floor((max - 1) / 2);
  return `${name.slice(0, max - 1 - end)}\u2026${name.slice(name.length - end)}`;
}

const x = (heading: number, bearing: number, view: number) => {
  const d = wrap180(bearing - heading);
  const off: -1 | 0 | 1 = Math.abs(d) <= view / 2 ? 0 : d < 0 ? -1 : 1;
  return { x: off === 0 ? 0.5 + d / view : off < 0 ? 0 : 1, off };
};

const countsWith = (m: CompassMarker, on: CompassMarker) => m.kind !== 'place' && (m.kind === 'mission') === (on.kind === 'mission') && isBackground(m.kind) === isBackground(on.kind);

/**
 * Markers that would lie on each other (also the ones waiting at the same edge) become one: the first in rank and
 * distance, with a count of the others. A place under a person is left out.
 */
export function joinMarkers(heading: number, markers: CompassMarker[], view = VIEW_DEG): CompassMarker[] {
  const out: (CompassMarker & { at: ReturnType<typeof x> })[] = [];
  for (const m of [...markers].sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || a.distance - b.distance)) {
    const at = x(heading, m.bearing, view);
    const under = out.find((o) => o.at.off === at.off && Math.abs(o.at.x - at.x) * STRIP_PX < JOIN_PX);
    if (!under) out.push({ ...m, at });
    // a count means more of the same: a goal under a person is not one more player
    else if (countsWith(m, under)) under.more = (under.more ?? 0) + 1 + (m.kind === 'mission' ? (m.more ?? 0) : 0);
  }
  return out.map(({ at: _, ...m }) => m);
}

/** A mission's name is long: cut in the middle, so that its start and its end stay. */
export const GOAL_NAME_MAX = 24;
export const markerName = (m: CompassMarker, name = m.kind === 'mission' ? cutName(m.label, GOAL_NAME_MAX) : m.label) => (m.more ? `${name} +${m.more}` : name);

/**
 * Markers on the strip; one that is out of view waits at the edge it is nearer to. People come before places and
 * nearer before farther when there is not room for all the words.
 */
export function place(heading: number, markers: CompassMarker[], view = VIEW_DEG): Placed[] {
  const taken: [number, number][][] = Array.from({ length: ROWS }, () => []);
  const out: Placed[] = [];
  const spans = new Map<Placed, [number, number]>();
  /** Where a mark's words lie: centred under the diamond, pushed inwards at the ends. */
  const span = (m: Placed, name: string): [number, number] => {
    const width = ((name.length + m.text.length + 1) * LETTER_PX + 14) / STRIP_PX;
    const left = Math.max(0, Math.min(1 - width, m.x - width / 2));
    return [left, left + width];
  };
  const free = (row: number, [a, b]: [number, number], not?: [number, number]) => taken[row].every((s) => s === not || b + WORD_GAP <= s[0] || a >= s[1] + WORD_GAP);
  /** The room for a mark's words: the whole name if there is room for it, else shorter ones. */
  const words = (m: Placed, label: string): boolean => {
    const person = m.kind !== 'place' && !isBackground(m.kind);
    const short = person ? cutName(label, NAME_MAX) : shortName(label);
    for (const cut of [...(label.length <= (m.kind === 'mission' ? GOAL_NAME_MAX : WHOLE_NAME_MAX) ? [label] : []), short, ...(person ? [cutName(label, NAME_MIN)] : [])]) {
      const name = markerName(m, cut);
      const at = span(m, name);
      const row = taken.findIndex((_, r) => free(r, at));
      if (row < 0) continue;
      taken[row].push(at);
      spans.set(m, at);
      m.row = row;
      m.name = name;
      return true;
    }
    return false;
  };
  // joined markers come in rank order: that is the order they get room in
  for (const marker of joinMarkers(heading, markers, view)) {
    // the background waits for the view to turn to it: no arrow at an edge
    if (isBackground(marker.kind) && x(heading, marker.bearing, view).off) continue;
    const m: Placed = { ...marker, ...x(heading, marker.bearing, view), text: markerFar(marker), name: markerName(marker), row: -1 };
    if (words(m, marker.label)) {
      out.push(m);
      continue;
    }
    // no room: counted to the nearest named mark, if one is near; else its diamond stands alone
    const near = out.filter((o) => o.row >= 0 && Math.abs(o.x - m.x) * STRIP_PX < CROWD_PX).sort((a, b) => Math.abs(a.x - m.x) - Math.abs(b.x - m.x))[0];
    if (!near) out.push(m);
    else if (countsWith(m, near)) {
      // the count widens the words: where that would run into others, the diamond stands alone instead
      const more = (near.more ?? 0) + 1 + (m.more ?? 0);
      const name = `${near.name.replace(/ \+\d+$/, '')} +${more}`;
      const was = spans.get(near)!, at = span(near, name);
      if (!free(near.row, at, was)) out.push(m);
      else {
        taken[near.row][taken[near.row].indexOf(was)] = at;
        spans.set(near, at);
        near.more = more;
        near.name = name;
      }
    }
  }
  return out;
}

export const headingText = (h: number) => `${String(Math.round(mod(h, 360)) % 360).padStart(3, '0')}°`;
