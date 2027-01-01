/**
 * The compass in open space: which view it is turned by (the camera's, read off the screen, else the way of movement
 * as an estimate), eased between readings, and what stands on it. Nothing of the view leaves this PC. No Electron
 * import.
 */
import type { LivePosition } from '../../../shared/location/carry';
import { bodyById, mod, pointOf, type Vec } from '../../../shared/location/geo';
import { GOALS_MAX, KIND_RANK, LIST_MAX, PEOPLE_MAX, type CompassMarker, type CompassState } from '../../../shared/location/compass';
import type { RouteBoxState } from '../../../shared/location/route-words';
import { basisOf, basisOfCourse, elText, planeBearing, say, scaleOf, seenFrom, toward, type Basis, type Said, type Scale } from '../../../shared/location/space';
import type { SpacePlace } from '../../../shared/location/space-places';
import { NEAR_M, type OwnMarker } from '../../../shared/location/own-markers';
import type { MissionGoal } from '../../../shared/missions/goals';
import { OWN_MAX, type OtherPosition } from './compass-state';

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

type Thing = Omit<CompassMarker, 'bearing' | 'distance' | 'el' | 'behind'> & { at: Vec };

const apart = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The marks of space, each where it is seen. Same kinds, order and limits as on a planet. Without a direction they are
 * a list: names and distances, nothing about where.
 */
export class SpaceMarks {
  #said = new Map<string, Said>();

  next(d: SpaceDirection | null, me: LivePosition, point: Vec, others: OtherPosition[], goals: MissionGoal[], own: OwnMarker[], now: number, places: SpacePlace[] = []): CompassState {
    const max = d ? PEOPLE_MAX : LIST_MAX;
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
    nearest(people).sort((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind]);
    // a spot is kept for the nearest place, as on a planet
    const room = max - (places.length ? 1 : 0);
    const things = people.slice(0, room);
    const add = (list: Thing[], most: number) => things.push(...nearest(list).slice(0, Math.max(0, Math.min(most, room - things.length))));
    add(goals.flatMap((g) => {
      const at = onBody(g.bodyId, g);
      return at ? [{ key: `goal:${g.key}`, label: g.name, kind: 'mission' as const, approx: me.estimate, at, ...(g.more ? { more: g.more } : {}) }] : [];
    }), GOALS_MAX);
    add(own.flatMap((o) => {
      if (o.system !== me.system) return [];
      const at = o.bodyId ? onBody(o.bodyId, o) : o.space;
      return at && apart(point, at) <= NEAR_M ? [{ key: o.key, label: o.name, kind: 'marker' as const, approx: me.estimate, at }] : [];
    }), OWN_MAX);
    // places in the order they are given: nearest first
    things.push(...places.slice(0, max - things.length).map((p): Thing => ({ key: `place:${p.id}`, label: p.name, kind: 'place', approx: me.estimate || !!p.rough, at: p.at })));
    const more = people.length - Math.min(people.length, room);
    if (!d) {
      this.#said.clear();
      return { strip: 'none', list: true, heading: 0, markers: things.map(({ at, ...m }) => ({ ...m, bearing: 0, distance: apart(point, at) })), more };
    }

    const said = new Map<string, Said>();
    const markers = things.map(({ at, ...m }): CompassMarker => {
      const s = say(seenFrom(d.view, point, at), this.#said.get(m.key));
      said.set(m.key, s);
      // a course says nothing about the roll: no up or down from it
      return { ...m, bearing: mod(d.heading + s.az, 360), distance: apart(point, at), ...(s.el !== undefined && d.strip === 'space' ? { el: s.el } : {}), ...(s.behind ? { behind: true } : {}) };
    });
    this.#said = said;
    const star = seenFrom(d.view, point, { x: 0, y: 0, z: 0 });
    return { strip: d.strip, heading: Math.round(d.heading * 10) / 10, scale: d.scale, sun: { bearing: mod(d.heading + star.az, 360), el: Math.round(star.el) }, markers, more };
  }

  reset(): void {
    this.#said.clear();
  }
}
