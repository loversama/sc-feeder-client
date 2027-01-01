/**
 * The compass in open space: which view it is turned by (the camera's, read off the screen, else the way of movement
 * as an estimate), eased between readings, and what stands on it. Nothing of the view leaves this PC. No Electron
 * import.
 */
import type { LivePosition } from '../../../shared/location/carry';
import { bearing, bodyById, mod, pointOf, spotOn, type Vec } from '../../../shared/location/geo';
import { KIND_RANK, type CompassMarker, type CompassState } from '../../../shared/location/compass';
import type { RouteBoxState } from '../../../shared/location/route-words';
import { basisOf, basisOfCourse, elText, planeBearing, say, scaleOf, seenFrom, toward, type Basis, type Said, type Scale } from '../../../shared/location/space';
import type { SpacePlace } from '../../../shared/location/space-places';
import { type OwnMarker } from '../../../shared/location/own-markers';
import type { MissionGoal } from '../../../shared/missions/goals';
import { fill, type OtherPosition } from './compass-state';

/** The view covers about two thirds of the way to a new reading in this time. It never goes past it. */
export const EASE_MS = 150;
/** A way of movement from a reading older than this is no longer shown: a turn since then would go unnoticed. */
export const COURSE_FRESH_MS = 90_000;
/** Slower than this is not really moving, m/s. */
const COURSE_SPEED = 20;

/**
 * The way of movement in open space: the velocity the carried position goes by, which comes from the readings
 * (shared/location/carry.ts). `speed`: the ship's, null out of one.
 */
export function courseOf(carried: { bodyId: string | null; readAt: number | null; ended: unknown; straight: { v?: Vec } | null } | null, speed: number | null, now: number): Vec | null {
  if (!carried || carried.ended || carried.bodyId || carried.readAt === null) return null;
  return (speed ?? 0) >= COURSE_SPEED && now - carried.readAt <= COURSE_FRESH_MS ? (carried.straight?.v ?? null) : null;
}

/** With no view and no way of movement the names and distances stay, while the last real reading is this young. */
export const LIST_FRESH_MS = 180_000;

export type SpaceDirection = { strip: 'space' | 'course'; heading: number; scale: Scale; view: Basis };

/** The view of one look, from the camera or else the course, eased from the last. */
export class SpaceView {
  #view: Basis | null = null;
  #strip: 'space' | 'course' | null = null;
  #heading: number | null = null;
  #scale: Scale = 1;
  #at = 0;

  next(camera: readonly [number, number, number] | null, course: Vec | null, at: Vec, now: number): SpaceDirection | null {
    const strip = camera ? 'space' : 'course';
    const to = camera ? basisOf(camera) : course && basisOfCourse(course);
    if (!to) return this.reset(), null;
    // from one source to the other the strip fades over, it does not turn across
    const from = strip === this.#strip ? this.#view : null;
    if (!from) (this.#heading = null), (this.#scale = 1);
    this.#view = from ? toward(from, to, 1 - Math.exp(-Math.max(0, now - this.#at) / EASE_MS)) : to;
    this.#strip = strip;
    this.#at = now;
    // looking straight out of the plane there is no number: the last one stays, and none beside it
    const bearing = planeBearing(this.#view.forward, at);
    this.#heading = bearing ?? this.#heading;
    if (this.#heading === null) return null;
    this.#scale = bearing === null ? 0 : scaleOf(this.#view.up, this.#scale);
    return { strip, heading: this.#heading, scale: this.#scale, view: this.#view };
  }

  reset(): void {
    this.#view = this.#strip = this.#heading = null;
    this.#scale = 1;
  }
}

/** The route's box in open space: where the step's end is seen, and "behind you" or how far up or down. */
export function aimBox(route: RouteBoxState, d: SpaceDirection, point: Vec, to: Vec, was: Said | undefined): { route: RouteBoxState; said: Said } {
  const said = say(seenFrom(d.view, point, to), was);
  const way = [said.behind ? 'behind you' : '', d.strip === 'space' ? elText(said.el) : ''].filter(Boolean).join(' ');
  return { route: { ...route, bearing: mod(d.heading + said.az, 360), ...(way ? { small: way } : {}) }, said };
}

/** Below the horizon or above it this much before it is said, and less before it stops being said. */
const EL_ON = 15;

/**
 * The sky on a planet's or moon's N, E, S, W strip: each thing at the compass direction under it, with how far up or
 * down where that is much.
 */
export function skyMarks(me: LivePosition, point: Vec, places: SpacePlace[], now: number): CompassMarker[] {
  const body = bodyById(me.bodyId!)!;
  const up = { x: point.x - body.centre.x, y: point.y - body.centre.y, z: point.z - body.centre.z };
  return places.filter((p) => apart(point, p.at) > p.blur).map((p) => {
    const distance = apart(point, p.at);
    const dot = (up.x * (p.at.x - point.x) + up.y * (p.at.y - point.y) + up.z * (p.at.z - point.z)) / (Math.hypot(up.x, up.y, up.z) * distance);
    const el = Math.round(Math.asin(Math.max(-1, Math.min(1, dot))) * (180 / Math.PI));
    const { at, ...m } = thing(p, me.estimate);
    return { ...m, bearing: bearing(me, spotOn(body, at, now)), distance, ...(Math.abs(el) >= EL_ON ? { el } : {}) };
  });
}

type Thing = Omit<CompassMarker, 'bearing' | 'distance' | 'el' | 'behind'> & { at: Vec };

const apart = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** A planet, moon or gate by its own sign; a station as any place. */
const thing = (p: SpacePlace, estimate: boolean): Thing => ({ key: `place:${p.id}`, label: p.name, kind: p.kind === 'station' ? 'place' : p.kind, approx: estimate || !!p.rough, at: p.at });

/**
 * The marks of space, each where it is seen. Same kinds, order and limits as on a planet. Without a direction they are
 * a list: names and distances, nothing about where.
 */
export class SpaceMarks {
  #said = new Map<string, Said>();

  /** `stations`: the nearest ones, by the player's choice; `sky`: the planets, moons and gates that belong on it. */
  next(d: SpaceDirection | null, me: LivePosition, point: Vec, others: OtherPosition[], goals: MissionGoal[], own: OwnMarker[], now: number, stations: SpacePlace[] = [], sky: SpacePlace[] = []): CompassState {
    const onBody = (bodyId: string, spot: { lat: number; lon: number; height: number }) => {
      const body = bodyById(bodyId);
      return body && body.system === me.system ? pointOf(body, spot, now) : null;
    };
    const nearest = <T extends { at: Vec }>(list: T[]) => list.sort((a, b) => apart(point, a.at) - apart(point, b.at));
    const people: Thing[] = [];
    for (const o of others) {
      if (o.system !== me.system) continue;
      const at = o.bodyId ? onBody(o.bodyId, o) : o.space;
      if (at) people.push({ key: o.key, label: o.name, kind: o.kind, approx: me.estimate || o.estimate, stale: o.stale, at });
    }
    // placed by `at` below; the limits and the order are the ground's
    const marks = fill<Thing>(!d, nearest(people).sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]),
      nearest(goals.flatMap((g) => {
        const at = onBody(g.bodyId, g);
        return at ? [{ key: `goal:${g.key}`, label: g.name, kind: 'mission' as const, approx: me.estimate, at, ...(g.more ? { more: g.more } : {}) }] : [];
      })),
      // markers left out here; those on a planet or moon are for when one is on it
      nearest(own.flatMap((o) => (o.system === me.system && !o.bodyId && o.space ? [{ key: o.key, label: o.name, kind: 'marker' as const, approx: me.estimate, at: o.space }] : []))),
      // in a list there is no direction anyway: a gate one is almost at stays in it
      [...nearest(sky.filter((p) => !d || apart(point, p.at) > p.blur).map((p): Thing => thing(p, me.estimate))),
        ...stations.map((p): Thing => thing(p, me.estimate))]);
    const placed = marks.markers;
    const more = marks.more;
    // a gate one is almost at: how far, and nothing about where
    const close = nearest(sky.filter((p) => p.kind === 'gate' && apart(point, p.at) <= p.blur).map((p): Thing => thing(p, me.estimate)))
      .map((t) => ({ key: t.key, label: t.label, kind: t.kind, distance: Math.round(apart(point, t.at)) }));
    const here = close.length ? { here: close } : {};
    if (!d) {
      this.#said.clear();
      return { strip: 'none', list: true, heading: 0, markers: placed.map(({ at, ...m }) => ({ ...m, bearing: 0, distance: apart(point, at) })), more };
    }

    const said = new Map<string, Said>();
    const markers = placed.map(({ at, ...m }): CompassMarker => {
      const s = say(seenFrom(d.view, point, at), this.#said.get(m.key));
      said.set(m.key, s);
      // a course says nothing about the roll: no up or down from it
      return { ...m, bearing: mod(d.heading + s.az, 360), distance: apart(point, at), ...(s.el !== undefined && d.strip === 'space' ? { el: s.el } : {}), ...(s.behind ? { behind: true } : {}) };
    });
    this.#said = said;
    const star = seenFrom(d.view, point, { x: 0, y: 0, z: 0 });
    return { strip: d.strip, heading: Math.round(d.heading * 10) / 10, scale: d.scale, sun: { bearing: mod(d.heading + star.az, 360), el: Math.round(star.el) }, markers, more, ...here };
  }

  reset(): void {
    this.#said.clear();
  }
}
