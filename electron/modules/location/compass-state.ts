/** What the compass shows, from telemetry's heading and the positions known. No Electron import. */
import { UNCONFIRMED_M, wayTo, type LivePosition } from '../../../shared/location/carry';
import { bearing, bodyById, type NearPlace, groundDistance, pointOf, spotOn, wrap180, mod, type Vec } from '../../../shared/location/geo';
import { cardinal, GOALS_MAX, inSpace, KIND_RANK, LIST_MAX, ORG_MAX, OWN_MAX, type CompassMarker, type CompassState, type StripKind } from '../../../shared/location/compass';
import type { OverlayRoster } from '../../../shared/overlay/overlay-resolve';
import type { MissionGoal } from '../../../shared/missions/goals';
import { type OwnMarker } from '../../../shared/location/own-markers';

/** Somebody whose position you may see. */
export type OtherPosition = {
  key: string;
  name: string;
  kind: 'party' | 'org';
  system: string;
  /** On or over a planet or moon (then lat, lon, height), else a point in the system. */
  bodyId: string | null;
  lat: number;
  lon: number;
  height: number;
  space?: Vec;
  estimate: boolean;
  stale: boolean;
};

/** A position older than this is drawn grey; the server takes it away, too. */
export const STALE_MS = 30_000;
/** Only for a roster that stopped coming: nothing this old is shown. */
export const GONE_MS = 120_000;

/** One roster the app receives, and when it arrived here. */
export type RosterSource = {
  kind: 'party' | 'org';
  roster: OverlayRoster | null | undefined;
  selfId: string | null | undefined;
  /** { room member id: the same person's id in every room }, when several rooms are read. */
  vids?: Record<string, string> | null;
  receivedAt: number;
};

/**
 * Everybody in the rosters with a young enough position, once each, the party first. Left out: yourself and whoever
 * sits in your ship. `at` and `generatedAt` are both server time, so their difference is taken there and only the time
 * since the roster arrived is measured here.
 */
export function peopleOf(sources: RosterSource[], now: number): OtherPosition[] {
  const ordered = [...sources].sort((a, b) => Number(a.kind !== 'party') - Number(b.kind !== 'party'));
  // one person can be in several rooms under another member id each
  const who = (s: RosterSource, m: { userId: string; name: string }) => [s.vids?.[m.userId], m.name.toLowerCase(), `${s.roster!.scope}:${s.roster!.id}:${m.userId}`].filter((k): k is string => !!k);
  const ships = new Set<string>();
  const seen = new Set<string>();
  for (const s of ordered) {
    const me = s.roster?.members.find((m) => m.userId === s.selfId);
    if (!me) continue;
    if (me.shipKey) ships.add(me.shipKey);
    who(s, me).forEach((k) => seen.add(k));
  }
  // in your ship by any roster: not shown from any
  for (const s of ordered) {
    for (const m of s.roster?.members ?? []) if (m.shipKey && ships.has(m.shipKey)) who(s, m).forEach((k) => seen.add(k));
  }
  const out: OtherPosition[] = [];
  for (const s of ordered) {
    if (!s.roster) continue;
    const sentAt = Date.parse(s.roster.generatedAt);
    for (const m of s.roster.members) {
      const p = m.position;
      const keys = who(s, m);
      if (!p || m.userId === s.selfId || m.status === 'offline' || keys.some((k) => seen.has(k))) continue;
      const age = sentAt - Date.parse(p.at) + (now - s.receivedAt);
      if (!(age < GONE_MS)) continue;
      const onBody = !!p.body && typeof p.lat === 'number' && typeof p.lon === 'number';
      const system = p.system ?? (p.body ? bodyById(p.body)?.system : undefined);
      if (!system || (!onBody && !p.space)) continue;
      keys.forEach((k) => seen.add(k));
      out.push({
        key: s.vids?.[m.userId] ?? m.userId, name: m.name, kind: s.kind, system,
        bodyId: onBody ? p.body! : null, lat: p.lat ?? 0, lon: p.lon ?? 0, height: p.alt ?? 0, space: onBody ? undefined : p.space,
        estimate: p.estimate === true, stale: age >= STALE_MS,
      });
    }
  }
  return out;
}

const apart = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The people in your system: on your planet or moon first, then by distance, the party before the orgs. On a planet
 * somebody elsewhere in the system has a compass direction too (the way to the point below them).
 */
export function markersFor(me: LivePosition, myPoint: Vec | null, others: OtherPosition[], now: number): CompassMarker[] {
  const body = me.bodyId ? bodyById(me.bodyId) : null;
  const from = body ? pointOf(body, me, now) : myPoint;
  const found: { here: boolean; m: CompassMarker }[] = [];
  for (const o of others) {
    const marker = { key: o.key, label: o.name, kind: o.kind, approx: me.estimate || o.estimate, stale: o.stale };
    const w = o.bodyId ? wayTo(me, o) : null;
    if (w) {
      found.push({ here: true, m: { ...marker, bearing: w.bearing, distance: w.distance } });
      continue;
    }
    if (!from || !me.system || o.system !== me.system) continue;
    const at = o.bodyId ? bodyById(o.bodyId) : null;
    const point = o.bodyId ? (at ? pointOf(at, o, now) : null) : o.space;
    if (!point) continue;
    found.push({ here: false, m: { ...marker, bearing: body ? bearing(me, spotOn(body, point, now)) : 0, distance: apart(from, point) } });
  }
  return found.sort((a, b) => KIND_RANK[a.m.kind] - KIND_RANK[b.m.kind] || Number(b.here) - Number(a.here) || a.m.distance - b.m.distance).map((f) => f.m);
}

/**
 * The goals on the planet or moon you are on, nearest first. A goal is exact, you may not be: the distance says so
 * ("~") after a while of flying on, and on a body whose turn is not confirmed.
 */
export function goalMarkers(me: LivePosition, goals: MissionGoal[]): CompassMarker[] {
  const approx = me.estimate || me.error >= UNCONFIRMED_M;
  return goals
    .flatMap((g) => {
      const w = wayTo(me, g);
      return w ? [{ key: `goal:${g.key}`, label: g.name, kind: 'mission' as const, bearing: w.bearing, distance: w.distance, approx, ...(g.more ? { more: g.more } : {}) }] : [];
    })
    .sort((a, b) => a.distance - b.distance)
    .slice(0, GOALS_MAX);
}

/** The automatic "Your ship", and how near counts as at it. */
const SHIP_KEY = 'marker:moment-ship';
export const AT_SHIP_M = 30;

/**
 * Map markers, yours and those shared with you, nearest first: on a planet or moon those on that one, out in space
 * those left out there, anywhere in the system.
 */
export function ownMarks(me: LivePosition, myPoint: Vec | null, markers: OwnMarker[], now: number): CompassMarker[] {
  const body = me.bodyId ? bodyById(me.bodyId) : null;
  const from = body ? pointOf(body, me, now) : myPoint;
  const approx = me.estimate || me.error >= UNCONFIRMED_M;
  const out: CompassMarker[] = [];
  for (const o of markers) {
    if (!from || o.system !== me.system || o.bodyId !== (body?.id ?? null)) continue;
    const w = o.bodyId ? wayTo(me, o) : null;
    if (!w && !o.space) continue;
    out.push({ key: o.key, label: o.name, kind: 'marker', approx, bearing: w?.bearing ?? 0, distance: w?.distance ?? apart(from, o.space!) });
    // your own ship is no mark while you stand at it, as far as the position can tell
    if (o.key === SHIP_KEY && out[out.length - 1].distance < Math.max(AT_SHIP_M, me.error)) out.pop();
  }
  return out.sort((a, b) => a.distance - b.distance).slice(0, OWN_MAX);
}

/** `seen`: the heading is where the camera looks (read off the screen), which comes in steps. */
export type Direction = { strip: StripKind; heading: number; ship?: boolean; seen?: boolean };

/** A place this near is where you stand. */
export const UNDERFOOT_M = 150;
/** A place takes the spot of one already listed only when it is this much nearer. */
const CLEARLY = 0.9;

/** The `count` nearest places, without two of nearly the same distance taking turns. */
export class NearPlaces {
  #ids = new Set<string>();

  next(all: NearPlace[], count: number): NearPlace[] {
    const away = all.filter((p) => p.distance > UNDERFOOT_M).sort((a, b) => a.distance - b.distance);
    const kept = away.filter((p) => this.#ids.has(p.id)).slice(0, count);
    for (const p of away) {
      if (kept.includes(p)) continue;
      if (kept.length < count) kept.push(p);
      else {
        const far = kept.reduce((a, b) => (b.distance > a.distance ? b : a), kept[0]);
        if (!far || p.distance >= far.distance * CLEARLY) break;
        kept[kept.indexOf(far)] = p;
      }
      kept.sort((a, b) => a.distance - b.distance);
    }
    this.#ids = new Set(kept.map((p) => p.id));
    return kept.sort((a, b) => a.distance - b.distance);
  }
}

/**
 * What goes on: everybody of the party, the nearest of the org, missions, your markers, then the places. A list has
 * only so many rows; one is kept for a place.
 */
export function fill<T extends Pick<CompassMarker, 'kind'>>(list: boolean, people: T[], goals: T[], own: T[], places: T[]): { markers: T[]; more: number } {
  const org = people.filter((p) => p.kind === 'org');
  const marks = [...people.filter((p) => p.kind !== 'org'), ...org.slice(0, ORG_MAX)];
  const max = list ? LIST_MAX : Infinity;
  const markers = marks.slice(0, max - (places.length ? 1 : 0));
  const more = people.length - markers.length;
  markers.push(...[...goals.slice(0, GOALS_MAX), ...own.slice(0, OWN_MAX)].slice(0, Math.max(0, max - (places.length ? 1 : 0) - markers.length)));
  markers.push(...places.slice(0, Math.max(0, max - markers.length)));
  return { markers, more };
}

/** The strip for what is known: the people on it, or under it in a list when it has no direction. */
export function compassState(direction: Direction, me: LivePosition | null, myPoint: Vec | null, others: OtherPosition[], now: number, goals: MissionGoal[] = [], own: OwnMarker[] = [], places?: NearPlace[], sky: CompassMarker[] = []): CompassState {
  // a position out in space has no north, whatever is remembered
  const strip: StripKind = me && !me.bodyId ? 'none' : direction.strip;
  const heading = strip === 'none' ? 0 : Math.round(direction.heading * 10) / 10;
  const people = me ? markersFor(me, myPoint, others, now) : [];
  // listed places, never one underfoot
  const listed = (places ?? (me?.near ? [me.near] : [])).filter((p) => p.distance > UNDERFOOT_M);
  const { markers, more } = fill(strip === 'none', people,
    me ? goalMarkers(me, goals) : [],
    me ? ownMarks(me, myPoint, own, now) : [],
    [...sky, ...listed.map((p): CompassMarker => ({ key: `place:${p.id}`, label: p.name, bearing: p.bearing, distance: p.distance, kind: 'place' }))]);
  // a list has no strip to show where: on a planet or moon the direction is said instead
  if (strip === 'none' && me?.bodyId) return { strip, heading, markers: markers.map((m) => ({ ...m, dir: cardinal(m.bearing) })), more };
  return { strip, heading, markers, more, ...(strip === 'walked' && direction.ship ? { ship: true } : {}) };
}

/** A walked direction needs two readings this far apart, metres, and at most this far apart in time. */
export const WALK_M = 15;
export const WALK_PAIR_MS = 90_000;
/** Faster than this between two readings was not on foot: something carried you, metres a second. */
export const WALK_FASTEST = 8;
/** After this long it says nothing about the way now. */
export const WALK_OLD_MS = 45_000;
/** At the edge of a planet's reach a heading comes and goes: it has to be gone, or back, this long. */
export const CHANGE_MS = 3000;

/** A real /showlocation: where and when. */
export type Reading = { at: number; bodyId: string | null; lat: number; lon: number; height?: number };

export type DirectionInput = {
  aboard: boolean;
  /** The ship's heading, only one that can be believed. */
  nose: number | null;
  reading: Reading | null;
  now: number;
  /** Seated: the ship is under way. */
  moving?: boolean;
  /** The game still sends a ship. */
  vehicle?: boolean;
  /** Where the camera looks on the planet one is on, from the game's own display; null without it. */
  view?: number | null;
};

/**
 * Which way the strip is turned. In a ship: the nose. Else, with the game's own display read, where the camera looks.
 * Without it the game sends no direction on foot: the way walked between two real readings, and right after getting
 * out the ship's last heading.
 */
export class Heading {
  #aboard: boolean | null = null;
  /** The ship's last believed heading, while the strip showed it. */
  #nose: number | null = null;
  #lostSince: number | null = null;
  #backSince: number | null = null;
  #from: Reading | null = null;
  #seen = 0;
  #walked: { heading: number; at: number; ship?: boolean } | null = null;
  #moving = false;
  /** Out of the seat while the ship was under way: the floor is not the ground. */
  #adrift = false;

  next(i: DirectionInput): Direction {
    const way = this.#telemetry(i);
    // the ship's nose comes first; where there is none, what the camera looks at
    const view = i.view ?? null;
    return view === null || (i.aboard && (i.nose !== null || way.strip === 'nose')) ? way : { strip: 'nose', heading: view, seen: true };
  }

  #telemetry(i: DirectionInput): Direction {
    const fresh = !!i.reading && i.reading.at > this.#seen ? i.reading : null;
    if (fresh) this.#seen = fresh.at;
    if (i.aboard) return this.#flying(i);
    if (this.#aboard) {
      this.#adrift = this.#moving;
      this.#walked = this.#nose === null || this.#adrift ? null : { heading: this.#nose, at: i.now, ship: true };
      this.#from = null;
    }
    this.#aboard = false;
    if (!i.vehicle) this.#adrift = false;
    if (fresh && !this.#adrift) this.#walk(fresh);
    const w = this.#walked;
    return w && i.now - w.at < WALK_OLD_MS ? { strip: 'walked', heading: w.heading, ...(w.ship ? { ship: true } : {}) } : { strip: 'none', heading: 0 };
  }

  #flying(i: DirectionInput): Direction {
    if (!this.#aboard) this.#nose = this.#lostSince = this.#backSince = null;
    const first = this.#aboard !== true;
    this.#aboard = true;
    this.#moving = !!i.moving;
    this.#adrift = false;
    this.#walked = this.#from = null;
    if (i.nose !== null) {
      this.#lostSince = null;
      // after a rest the heading has to hold before the strip comes back to life
      if (!first && this.#nose === null) {
        this.#backSince ??= i.now;
        if (i.now - this.#backSince < CHANGE_MS) return { strip: 'none', heading: 0 };
      }
      this.#backSince = null;
      this.#nose = i.nose;
      return { strip: 'nose', heading: i.nose };
    }
    this.#backSince = null;
    if (this.#nose !== null) {
      this.#lostSince ??= i.now;
      if (i.now - this.#lostSince < CHANGE_MS) return { strip: 'nose', heading: this.#nose };
      this.#nose = null;
    }
    return { strip: 'none', heading: 0 };
  }

  #walk(r: Reading): void {
    const from = this.#from;
    const body = r.bodyId ? bodyById(r.bodyId) : null;
    if (!body || !from || from.bodyId !== r.bodyId || r.at - from.at >= WALK_PAIR_MS) {
      this.#from = body ? r : null;
      return;
    }
    // too near the last one says nothing: the next reading is measured from the same spot
    const far = groundDistance(from, r, body.radius);
    if (far < WALK_M) return;
    if (Math.hypot(far, (r.height ?? 0) - (from.height ?? 0)) >= WALK_FASTEST * ((r.at - from.at) / 1000)) {
      this.#walked = null;
      this.#from = r;
      return;
    }
    this.#walked = { heading: bearing(from, r), at: r.at };
    this.#from = r;
  }

  /** Dead, in a menu: what was known is over. */
  reset(): void {
    this.#aboard = this.#nose = this.#lostSince = this.#backSince = this.#from = this.#walked = null;
    this.#moving = this.#adrift = false;
  }
}

/** Distances change this often at most. */
export const DISTANCE_MS = 1000;
/** A mark covers about two thirds of the way to its new bearing in this time. */
const GLIDE_MS = 300;

/** Keeps the marks calm between one state and the next: distances at most once a second, bearings glide. */
export class Calm {
  #marks = new Map<string, { bearing: number; distance: number; approx?: boolean; at: number }>();
  #at = 0;
  #heading: number | null = null;

  next(state: CompassState, now: number): CompassState {
    const k = 1 - Math.exp(-Math.max(0, now - this.#at) / GLIDE_MS);
    this.#at = now;
    const kept = new Map<string, { bearing: number; distance: number; approx?: boolean; at: number }>();
    // in space the view itself is eased before the marks are placed by it (compass-space.ts)
    const space = inSpace(state.strip);
    const markers = state.markers.map((m) => {
      const was = this.#marks.get(m.key);
      const fresh = !was || now - was.at >= DISTANCE_MS;
      const turn = was ? wrap180(m.bearing - was.bearing) : 0;
      const v = {
        bearing: space || !was || Math.abs(turn) < 0.2 ? m.bearing : mod(was.bearing + turn * k, 360),
        distance: fresh ? m.distance : was.distance,
        approx: fresh ? m.approx : was.approx,
        at: fresh ? now : was.at,
      };
      kept.set(m.key, v);
      return { ...m, bearing: Math.round(v.bearing * 10) / 10, distance: Math.round(v.distance), approx: v.approx };
    });
    this.#marks = kept;
    // the ship's nose is followed as it is; a way walked or a camera read changes in steps, so the strip glides there
    const off = this.#heading === null ? 0 : wrap180(state.heading - this.#heading);
    const heading = space || (state.strip !== 'walked' && !state.seen) || this.#heading === null || Math.abs(off) < 0.5 ? state.heading : Math.round(mod(this.#heading + off * k, 360) * 10) / 10;
    this.#heading = state.strip === 'none' ? null : heading;
    return { ...state, heading, markers };
  }
}

export type Moment = {
  streaming: boolean;
  /** The game's own word for where it is; null when it has not said. */
  stage: string | null;
  menu: boolean;
  dead: boolean;
};

/** May the compass be up at all? Whenever the player is in the game. */
export const compassMay = (m: Moment) => m.streaming && (!m.stage || m.stage === 'In game') && !m.dead;


/** The strip shows once a heading has held this long, and goes this long after it is lost. */
export const SHOW_AFTER_MS = 2000;
export const HIDE_AFTER_MS = 3000;
/**
 * On foot the direction is read off the screen and drops out at any moment. One reading lasts 4 s, so one alone never
 * brings the compass up; once up it stays through a gap; and after it has gone it is slower to come back.
 */
export const FOOT_SHOW_MS = 5000;
export const FOOT_HOLD_MS = 10_000;
export const FOOT_BACK_MS = 15_000;
export const FOOT_AGAIN_MS = 60_000;
/**
 * Without the screen reading there is no compass on foot, and a ship's section that comes and goes there must not
 * bring one up again and again: soon after it went that way, a ship has to be there this long.
 */
export const SHIP_AGAIN_MS = 20_000;

/** Once up it stays this long, and once gone it stays away this long: it never blinks. */
export const DWELL_MS = 15_000;
/** In a ship a heading that is gone is waited for this long, the strip standing still; dimmed after `DIM_MS`. */
export const LOST_MS = 15_000;
export const DIM_MS = 4000;
/** And once it has gone, a real heading has to be there this long. */
export const BACK_MS = 5000;
/** On foot it comes back no more often than this. */
export const FOOT_ONCE_MS = 60_000;

/**
 * No compass where there is no heading to trust: only the ship's own counts, not a direction walked and not none.
 * At the edge of where the game has one it comes and goes, so neither way is at once.
 */
export class StripGate {
  #since: number | null = null;
  #lostSince: number | null = null;
  #shown: CompassState | null = null;
  #goneAt: number | null = null;
  #shownAt = 0;
  /** When a ship was last left, or its section lost. */
  #leftAt: number | null = null;
  #aboard = true;
  #screen = true;
  #listSince: number | null = null;
  #list: CompassState | null = null;

  /**
   * The strip by `next`; where there is none, the list of open space. The list comes after the same short wait as a
   * strip, and stays until the strip that takes its place is there.
   */
  look(state: CompassState | null, now: number, aboard?: boolean, screen?: boolean, jump?: boolean): CompassState | null {
    const shown = this.#look(state, now, aboard, screen, jump);
    // a strip held over a gap keeps only the people still there: somebody who stops sharing is gone at once
    if (!shown || !state || !inSpace(shown.strip)) return shown;
    const there = new Set(state.markers.map((m) => m.key));
    const gone = (m: CompassMarker) => (m.kind === 'party' || m.kind === 'org') && !there.has(m.key);
    return shown.markers.some(gone) ? { ...shown, markers: shown.markers.filter((m) => !gone(m)) } : shown;
  }

  #look(state: CompassState | null, now: number, aboard?: boolean, screen?: boolean, jump?: boolean): CompassState | null {
    const strip = this.next(state?.list ? { ...state, list: undefined } : state, now, aboard, screen, jump);
    // counted also while a strip is still held: the list takes over from it without a gap
    this.#listSince = state?.list ? (this.#listSince ?? now) : null;
    if (strip && !(state?.list && strip.strip === 'none')) return (this.#list = null), strip;
    if (state?.list) return now - this.#listSince! >= SHOW_AFTER_MS || this.#list ? (this.#list = state) : null;
    return inSpace(state?.strip) ? this.#list : (this.#list = null);
  }

  /**
   * `aboard`: in a ship, where the heading is the ship's own. `screen`: the screen reading is on and has worked.
   * `jump`: under way in a quantum jump, which is a real leave. Without telemetry `state` is null and the rest stays.
   */
  next(state: CompassState | null, now: number, aboard = this.#aboard, screen = this.#screen, jump = false): CompassState | null {
    this.#screen = screen;
    if (!screen && !aboard && this.#aboard && (this.#shown || this.#leftAt !== null)) this.#leftAt = now;
    this.#aboard = aboard;
    if (state && (state.strip === 'nose' || inSpace(state.strip))) {
      this.#lostSince = null;
      this.#since ??= now;
      if (!this.#shown) {
        const gone = this.#goneAt !== null;
        const flapped = !screen && this.#leftAt !== null && now - this.#leftAt < FOOT_AGAIN_MS;
        const wait = aboard ? (flapped ? SHIP_AGAIN_MS : gone ? BACK_MS : SHOW_AFTER_MS) : gone ? FOOT_BACK_MS : FOOT_SHOW_MS;
        if (now - this.#since < wait || (gone && (now - this.#goneAt! < DWELL_MS || (!aboard && now - this.#shownAt < FOOT_ONCE_MS)))) return null;
        this.#shownAt = now;
      }
      return (this.#shown = state);
    }
    this.#since = null;
    if (!this.#shown) return null;
    this.#lostSince ??= now;
    const lost = now - this.#lostSince;
    // never up for less than DWELL_MS; out of the ship with no screen reading there is nothing to wait for after that
    const goes = now - this.#shownAt >= DWELL_MS && lost >= (aboard ? (jump ? HIDE_AFTER_MS : LOST_MS) : screen ? FOOT_HOLD_MS : 0);
    if (goes) {
      this.#shown = null;
      this.#goneAt = now;
      return null;
    }
    if (aboard && lost < DIM_MS) return this.#shown;
    // held: the strip stands where it was, dimmed and without degrees; the marks and distances go on
    // in space the marks of a state without a view have no place on the strip: the last ones stand
    return { ...this.#shown, held: true, ...(state && !inSpace(this.#shown.strip) ? { markers: state.markers.map(({ dir: _, ...m }) => m), more: state.more } : {}) };
  }

  /** Death or no game: gone at once. The game's menu is only a look away. */
  reset(): void {
    this.#since = this.#lostSince = this.#shown = this.#goneAt = this.#leftAt = null;
    this.#aboard = true;
    this.#screen = true;
    this.#shownAt = 0;
    this.#listSince = this.#list = null;
  }
}

export type Frame = {
  /** The switch is on and the game runs. */
  on: boolean;
  now: number;
  /** null without telemetry: none, or no word of a player or ship. */
  seen: { moment: Moment; aboard: boolean; heading: number | null; quantum: boolean; screen: boolean; draw(): CompassState } | null;
};

/** One look of the window: what the compass shows now, or null. */
export function compassFrame(gate: StripGate, f: Frame): CompassState | null {
  if (!f.on) return gate.reset(), null;
  if (!f.seen) return gate.next(null, f.now);
  const s = f.seen;
  if (!compassMay(s.moment)) return gate.reset(), null;
  const drawn = s.draw();
  // a ship's heading that is not real counts as none, whatever is still remembered of it
  const state: CompassState = s.aboard && s.heading === null && !drawn.seen && !inSpace(drawn.strip) ? { ...drawn, strip: 'none' } : drawn;
  return gate.look(state, f.now, s.aboard, s.screen, s.quantum);
}
