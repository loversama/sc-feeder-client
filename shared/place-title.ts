/**
 * The place's name on screen when you arrive somewhere: when it appears. Pure; the window is
 * electron/modules/title, the looks are src/place-title. Nothing here is sent anywhere.
 */
import { getPlace, resolvePlace, type Place } from './places';

export type PlaceTitle = {
  name: string;
  /** the planet or moon it is on; '' in open space, or when the place is the planet or moon itself */
  body: string;
  system: string;
  localTime?: string;
  kind: 'arrive' | 'jump';
  look: string;
};
export type Arrival = Omit<PlaceTitle, 'look'> & { id: string };

/** A place as live telemetry names it. */
export type Ref = { id?: string; name?: string };
export type TitleReading = {
  now: number;
  /** in the game world: telemetry is fresh, no menu, no loading screen */
  playing: boolean;
  /** downed or dead */
  down: boolean;
  missile: boolean;
  /** where telemetry has you, outermost first */
  path: Ref[];
  trip: { stage: string; target: Ref | null; since: number } | null;
};

/** After the app started, and after a menu, a loading screen or a death: where you are is not an arrival. */
export const START_MS = 15_000;
export const RESUME_MS = 8_000;
/** Several arrivals within this: only the last is shown. */
export const SETTLE_MS = 2_500;
export const SAME_AGAIN_MS = 60_000;
/** No name for this long after the last hit. */
export const FIGHT_MS = 20_000;

/** The place a name is, exactly. "Near" something is not being there, and a system or a star is no arrival. */
export function namedPlace(ref: Ref | null | undefined): Place | null {
  for (const said of [ref?.id, ref?.name]) {
    const hit = resolvePlace(said);
    if (hit?.match === 'exact') return ['system', 'star', 'belt'].includes(hit.place.kind) ? null : hit.place;
  }
  return null;
}

const above = (p: Place): Place[] => {
  const out: Place[] = [];
  for (let up = getPlace(p.parent); up && out.length < 8; up = getPlace(up.parent)) out.push(up);
  return out;
};

export function arrivalAt(p: Place, kind: Arrival['kind']): Arrival {
  const body = above(p).find((x) => x.kind === 'planet' || x.kind === 'moon');
  return { id: p.id, name: p.name, body: body?.name ?? '', system: getPlace(p.system)?.name ?? '', kind };
}

/**
 * Is the game in front? `hidden`: its window is minimised or not to be seen. `foreground`: it is the window in front;
 * null where the system cannot be asked, and then running is all that is known.
 */
export const gameIsInFront = (hidden: boolean, foreground: boolean | null): boolean => !hidden && foreground !== false;

type Box = { x: number; y: number; width: number; height: number };

/** Pixels at the picture's right edge that the party list takes, when it reaches below 60 % of the height; else 0. */
export function keepRight(picture: Box, list: Box | null): number {
  if (!list || list.x >= picture.x + picture.width || list.x + list.width <= picture.x || list.y + list.height <= picture.y + picture.height * 0.6) return 0;
  return Math.max(0, Math.round(picture.x + picture.width - list.x));
}

export class PlaceTitleWatch {
  /** the places you were in at the last reading; null = the next one only says where you are */
  #in: Set<string> | null = null;
  #quietUntil: number;
  #fightUntil = 0;
  #jump = -1;
  #pending: { place: Place; kind: Arrival['kind']; due: number } | null = null;
  #shown = new Map<string, number>();

  constructor(startedAt: number) {
    this.#quietUntil = startedAt + START_MS;
  }

  /** A hit, a missile, shields gone: nothing for a while, and nothing held back for later. */
  danger(now: number): void {
    this.#fightUntil = now + FIGHT_MS;
    this.#pending = null;
  }

  next(r: TitleReading): Arrival | null {
    if (!r.playing || r.down) {
      this.#in = null;
      this.#pending = null;
      return null;
    }
    if (r.missile) this.danger(r.now);
    if (r.trip?.stage === 'travelling') {
      this.#pending = null; // what you fly through is not where you are
      return null;
    }
    const here = r.path.map(namedPlace).filter((p): p is Place => !!p);
    if (!this.#in) {
      if (!r.path.length) return null;
      this.#in = new Set(here.map((p) => p.id));
      this.#quietUntil = Math.max(this.#quietUntil, r.now + RESUME_MS);
      this.#jump = r.trip?.since ?? -1;
      return null;
    }
    const inner = here[here.length - 1];
    const entered = inner && !this.#in.has(inner.id) ? inner : null;
    // an empty path is a gap in the readings, not leaving: keep what we had
    if (r.path.length) this.#in = new Set(here.map((p) => p.id));
    if (r.now < this.#quietUntil) return null;
    if (entered) this.#add(entered, 'arrive', r.now);
    if (r.trip?.stage === 'arrived' && r.trip.since !== this.#jump) {
      const target = namedPlace(r.trip.target);
      // the game may name the target a moment after the jump ends
      if (target) {
        this.#jump = r.trip.since;
        this.#add(target, 'jump', r.now);
      }
    }
    const due = this.#pending;
    if (!due || r.now < due.due) return null;
    this.#pending = null;
    if (r.now < this.#fightUntil || r.now - (this.#shown.get(due.place.id) ?? -Infinity) < SAME_AGAIN_MS) return null;
    this.#shown.set(due.place.id, r.now);
    return arrivalAt(due.place, due.kind);
  }

  #add(place: Place, kind: Arrival['kind'], now: number): void {
    const had = this.#pending;
    if (had?.place.id === place.id) {
      if (kind === 'jump') had.kind = 'jump';
      return;
    }
    // the more exact one wins: a city over its planet
    if (had && above(had.place).some((p) => p.id === place.id)) return;
    this.#pending = { place, kind, due: now + SETTLE_MS };
  }
}
