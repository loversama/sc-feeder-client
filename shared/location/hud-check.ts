/**
 * Whether what was read off the screen can be true. A misread digit is the danger, so a reading is only taken when it
 * fits the game's own other row for the same place and the reading a moment before. Pure.
 */
import { ALL_BODIES, bodyAt, deg, pointOf, spotOn, rad, type Body, type Vec } from './geo';
import type { Hud } from './hud-read';

/** The two rows print the same place in two frames: further apart than this (metres) means a misread. */
const FRAMES_M = 100;
/** A row further than this from its centre is a large frame's: a planet's or the system's. */
const LARGE_M = 50_000;
/** Between two readings: the speed telemetry gives, with room, and this much on top. */
const SPEED_ROOM = 1.3;
const SLACK_M = 150;
/** Nobody is further under a body's radius than this: valleys and caves are shallower. */
const DEPTH = { share: 0.02, least: 5000 };
/** An older reading says nothing about this one. */
const PAIR_MS = 5000;

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export type Taken = {
  /** The position in the system's frame, as the rest of the app wants it. null: near a body without its own row. */
  p: Vec | null;
  /** The same seen from the body one is at: in the planet's own turning frame and in the system's; null in open space. */
  at: { body: Body; local: Vec; fromCentre: Vec } | null;
};

/**
 * The row that is the planet's own frame, whatever the game calls the planet: as far from the centre as the system's
 * position says, and as high on the axis. Its latitude and longitude need no sum of ours about the planet's turn.
 */
export function planetRow(root: Vec, zones: Vec[], body: Body): Vec | null {
  const r = distance(root, body.centre), z = root.z - body.centre.z;
  return zones.find((p) => Math.abs(Math.hypot(p.x, p.y, p.z) - r) <= FRAMES_M && Math.abs(p.z - z) <= FRAMES_M) ?? null;
}

export class HudCheck {
  #last: { where: Vec; body: string; at: number; speed: number } | null = null;

  forget(): void {
    this.#last = null;
  }

  /** What to take, or null. `speed`: from telemetry, metres a second; null on foot. */
  accept(hud: Pick<Hud, 'root' | 'zones'>, at: number, speed: number | null, system: string | null): Taken | null {
    const { root } = hud;
    if (!root) return null;
    const body = bodyAt(root, system);
    // a large row that is neither the system's place nor the body's: one of the two is misread
    const odd = hud.zones.filter((z) => Math.hypot(z.x, z.y, z.z) > LARGE_M && distance(z, root) > FRAMES_M);
    const contradicted = body
      ? !!odd.length && !planetRow(root, hud.zones, body)
      : odd.some((z) => ALL_BODIES.some((b) => (!system || b.system === system) && Math.abs(Math.hypot(z.x, z.y, z.z) / b.radius - 1) < 0.02));
    if (contradicted) {
      this.#last = null;
      return null;
    }
    let taken: Taken = { p: root, at: null };
    if (body) {
      const fromCentre = { x: root.x - body.centre.x, y: root.y - body.centre.y, z: root.z - body.centre.z };
      // further out than the body's own space it is open space (bodyAt); far under the ground it is a misread
      if (Math.hypot(fromCentre.x, fromCentre.y, fromCentre.z) - body.radius < -Math.max(DEPTH.least, body.radius * DEPTH.share)) {
        this.#last = null;
        return null;
      }
      const local = planetRow(root, hud.zones, body);
      if (!local) {
        // on a station, or that row is covered: no position on a planet from this. Which way north is, our own sums
        // for the planet's turn can say.
        this.#last = null;
        const s = spotOn(body, root, at), r = body.radius + s.height, flat = r * Math.cos(rad(s.lat));
        return { p: null, at: { body, local: { x: flat * Math.cos(rad(s.lon)), y: flat * Math.sin(rad(s.lon)), z: r * Math.sin(rad(s.lat)) }, fromCentre } };
      }
      const r = Math.hypot(local.x, local.y, local.z);
      const p = pointOf(body, { lat: deg(Math.asin(local.z / r)), lon: deg(Math.atan2(local.y, local.x)), height: r - body.radius }, at);
      taken = { p, at: { body, local, fromCentre } };
    }
    // compared on the ground: in the system's frame a standing ship moves by hundreds of metres a second
    const before = this.#last;
    const now = { where: taken.at?.local ?? root, body: body?.id ?? '', at, speed: speed ?? 0 };
    this.#last = now;
    if (!before || before.body !== now.body || at - before.at > PAIR_MS) return null;
    const reach = (Math.max(before.speed, now.speed) * SPEED_ROOM * (at - before.at)) / 1000 + SLACK_M;
    return distance(before.where, now.where) <= reach ? taken : null;
  }
}
