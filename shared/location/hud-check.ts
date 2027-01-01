/**
 * Whether what was read off the screen can be true. A misread digit is the danger, so a reading is only taken when it
 * fits the game's own other row for the same place and the reading a moment before. Pure.
 */
import { ALL_BODIES, bodyAt, deg, pointOf, spotOn, rad, type Body, type Vec } from './geo';
import type { Hud } from './hud-read';

/** A large row this far from the system's place is no second printing of it. */
const FRAMES_M = 100;
/**
 * The system's and the planet's rows print one place in one picture: as far from the centre and as high on the axis, to
 * well within this. Further apart, and a digit of one of them is wrong.
 */
const SAME_PLACE_M = 3;
/** A row further than this from its centre is a large frame's: a planet's or the system's. */
const LARGE_M = 50_000;
/** Between two readings: the speed telemetry gives, with room, and this much on top. */
const SPEED_ROOM = 1.3;
const SLACK_M = 150;
/** Nobody is further under a body's radius than this: valleys and caves are shallower. */
const DEPTH = { share: 0.02, least: 5000 };
/** An older reading says nothing about this one. */
const PAIR_MS = 5000;
/** For this long after a reading that was taken, one that can be reached from it is taken on its own. */
const HOLD_MS = 20_000;

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export type Taken = {
  /** The position in the system's frame, as the rest of the app wants it. */
  p: Vec;
  /** From the system's row alone (no planet's row: a station in orbit, or that row covered), as /showlocation says it. */
  bare: boolean;
  /** The same seen from the body one is at: in the planet's own turning frame and in the system's; null in open space. */
  at: { body: Body; local: Vec; fromCentre: Vec } | null;
};

/**
 * The row that is the planet's own frame, whatever the game calls the planet: as far from the centre as the system's
 * position says, and as high on the axis. Its latitude and longitude need no sum of ours about the planet's turn.
 */
export function planetRow(root: Vec, zones: Vec[], body: Body, within = SAME_PLACE_M): Vec | null {
  const r = distance(root, body.centre), z = root.z - body.centre.z;
  return zones.find((p) => Math.abs(Math.hypot(p.x, p.y, p.z) - r) <= within && Math.abs(p.z - z) <= within) ?? null;
}

/** Why the last look gave nothing: for the log's counts. */
export type Why = 'no row' | 'one row' | 'contradiction' | 'too far' | 'first';

/** One reading, as the next is compared with it. `local`: the planet's own row; `own`: our sums from the system's. */
type Seen = { root: Vec; local: Vec | null; own: Vec | null; body: string; at: number; speed: number };

const near = (a: Seen, b: Seen) => {
  if (a.body !== b.body) return false;
  const reach = (Math.max(a.speed, b.speed) * SPEED_ROOM * (b.at - a.at)) / 1000 + SLACK_M;
  // on the ground: in the system's frame a standing ship moves by hundreds of metres a second, a station does not
  if (a.local && b.local) return distance(a.local, b.local) <= reach;
  return (!!a.own && !!b.own && distance(a.own, b.own) <= reach) || distance(a.root, b.root) <= reach;
};

export class HudCheck {
  #last: Seen | null = null;
  /** The last one taken. */
  #good: Seen | null = null;
  why: Why = 'no row';

  forget(): void {
    this.#last = this.#good = null;
  }

  #no(why: Why): null {
    this.why = why;
    return null;
  }

  /** What to take, or null (`why` says why). `speed`: from telemetry, metres a second; null on foot. */
  accept(hud: Pick<Hud, 'root' | 'zones'> & { sure?: boolean }, at: number, speed: number | null, system: string | null): Taken | null {
    const { root, sure = false } = hud;
    if (!root) return this.#no('no row');
    const body = bodyAt(root, system);
    // a large row that is neither the system's place nor the body's: one of the two is misread. With the system's
    // place read the same in both its rows, it is the other one.
    const odd = hud.zones.filter((z) => Math.hypot(z.x, z.y, z.z) > LARGE_M && distance(z, root) > FRAMES_M);
    const contradicted = !sure && (body
      ? !!odd.length && !planetRow(root, hud.zones, body, FRAMES_M)
      : odd.some((z) => ALL_BODIES.some((b) => (!system || b.system === system) && Math.abs(Math.hypot(z.x, z.y, z.z) / b.radius - 1) < 0.02)));
    if (contradicted) {
      this.#last = null;
      return this.#no('contradiction');
    }
    let taken: Taken = { p: root, bare: true, at: null };
    let own: Vec | null = null, local: Vec | null = null;
    if (body) {
      const fromCentre = { x: root.x - body.centre.x, y: root.y - body.centre.y, z: root.z - body.centre.z };
      // further out than the body's own space it is open space (bodyAt); far under the ground it is a misread
      if (Math.hypot(fromCentre.x, fromCentre.y, fromCentre.z) - body.radius < -Math.max(DEPTH.least, body.radius * DEPTH.share)) {
        this.#last = null;
        return this.#no('contradiction');
      }
      // which way north is, our own sums for the planet's turn can say
      const s = spotOn(body, root, at), r = body.radius + s.height, flat = r * Math.cos(rad(s.lat));
      own = { x: flat * Math.cos(rad(s.lon)), y: flat * Math.sin(rad(s.lon)), z: r * Math.sin(rad(s.lat)) };
      local = planetRow(root, hud.zones, body);
      if (local) {
        const length = Math.hypot(local.x, local.y, local.z);
        const p = pointOf(body, { lat: deg(Math.asin(local.z / length)), lon: deg(Math.atan2(local.y, local.x)), height: length - body.radius }, at);
        taken = { p, bare: false, at: { body, local, fromCentre } };
      } else taken = { p: root, bare: true, at: { body, local: own, fromCentre } };
    }
    // nothing but the system's row to go by: only when both its printings were read and agree
    if (taken.bare && !sure) return this.#no('one row');
    const now: Seen = { root, local, own, body: body?.id ?? '', at, speed: speed ?? 0 };
    const before = this.#last, good = this.#good;
    this.#last = now;
    if ((before && at - before.at <= PAIR_MS && near(before, now)) || (good && at - good.at <= HOLD_MS && near(good, now))) {
      this.#good = now;
      return taken;
    }
    return this.#no((before && at - before.at <= PAIR_MS) || (good && at - good.at <= HOLD_MS) ? 'too far' : 'first');
  }
}
