/** What the compass shows, from telemetry's heading and the positions known. No Electron import. */
import { wayTo, type LivePosition } from '../../../shared/location/carry';
import { bearing, bodyById, pointOf, spotOn, wrap180, mod, type Vec } from '../../../shared/location/geo';
import { KIND_RANK, LIST_MAX, PEOPLE_MAX, type CompassMarker, type CompassState } from '../../../shared/location/compass';
import type { OverlayRoster } from '../../../shared/overlay/overlay-resolve';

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
 * `heading` (only one that can be trusted, else null) gives the strip; without it the same people are a list. null:
 * nothing to show.
 */
export function compassState(heading: number | null, me: LivePosition | null, myPoint: Vec | null, others: OtherPosition[], now: number): CompassState | null {
  // a position out in space has no north, whatever the game says about a heading
  const strip = heading !== null && (!me || !!me.bodyId);
  const people = me ? markersFor(me, myPoint, others, now) : [];
  const markers = people.slice(0, strip ? PEOPLE_MAX : LIST_MAX);
  const more = people.length - markers.length;
  if (!strip) return markers.length ? { heading: null, markers, more } : null;
  // The nearest listed place, as long as it is not underfoot and there is a place left.
  if (me?.near && me.near.distance > 150 && markers.length < PEOPLE_MAX) markers.push({ key: `place:${me.near.id}`, label: me.near.name, bearing: me.near.bearing, distance: me.near.distance, kind: 'place' });
  return { heading: Math.round(heading! * 10) / 10, markers, more };
}

/** Distances change this often at most. */
export const DISTANCE_MS = 1000;
/** A mark covers about two thirds of the way to its new bearing in this time. */
const GLIDE_MS = 300;

/** Keeps the marks calm between one state and the next: distances at most once a second, bearings glide. */
export class Calm {
  #marks = new Map<string, { bearing: number; distance: number; approx?: boolean; at: number }>();
  #at = 0;

  next(state: CompassState, now: number): CompassState {
    const k = 1 - Math.exp(-Math.max(0, now - this.#at) / GLIDE_MS);
    this.#at = now;
    const kept = new Map<string, { bearing: number; distance: number; approx?: boolean; at: number }>();
    const markers = state.markers.map((m) => {
      const was = this.#marks.get(m.key);
      const fresh = !was || now - was.at >= DISTANCE_MS;
      const turn = was ? wrap180(m.bearing - was.bearing) : 0;
      const v = {
        bearing: !was || Math.abs(turn) < 0.2 ? m.bearing : mod(was.bearing + turn * k, 360),
        distance: fresh ? m.distance : was.distance,
        approx: fresh ? m.approx : was.approx,
        at: fresh ? now : was.at,
      };
      kept.set(m.key, v);
      return { ...m, bearing: Math.round(v.bearing * 10) / 10, distance: Math.round(v.distance), approx: v.approx };
    });
    this.#marks = kept;
    return { ...state, markers };
  }
}

/** Strip and list change over only when the new one has been due this long. */
export const CHANGE_MS = 3000;

/**
 * Heading or none decides between strip and list. At the edge of a planet's reach it comes and goes: the one that is up
 * stays until the other has been due for a while. Given the trusted heading, it answers the heading to draw with.
 */
export class SteadyHeading {
  #strip: boolean | null = null;
  #last: number | null = null;
  #since: number | null = null;

  next(heading: number | null, now: number): number | null {
    const due = heading !== null;
    if (heading !== null) this.#last = heading;
    if (this.#strip === null || due === this.#strip) {
      this.#strip = due;
      this.#since = null;
    } else {
      this.#since ??= now;
      if (now - this.#since >= CHANGE_MS) {
        this.#strip = due;
        this.#since = null;
      }
    }
    return this.#strip ? this.#last : null;
  }

  /** Nothing was up: the next one comes at once. */
  reset(): void {
    this.#strip = this.#since = this.#last = null;
  }
}

export type Moment = {
  streaming: boolean;
  /** The game's own word for where it is; null when it has not said. */
  stage: string | null;
  menu: boolean;
  dead: boolean;
  jumping: boolean;
};

/** May the compass or the list be up at all? */
export const compassMay = (m: Moment) => m.streaming && !m.menu && (!m.stage || m.stage === 'In game') && !m.dead && !m.jumping;
