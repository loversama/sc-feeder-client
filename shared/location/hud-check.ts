/**
 * Whether what was read off the screen can be true. A misread digit is the danger, so a reading is only taken when it
 * fits the game's own other row for the same place and the reading a moment before. Pure.
 */
import { ALL_BODIES, bodyAt, deg, pointOf, spotOn, rad, type Body, type Vec } from './geo';
import { confirmed, fill } from './hud-fill';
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
/** A reading alone after a gap: the game's altitude and the height read agree this closely, plus what is climbed in this long. */
const HEIGHT_M = 50;
const HEIGHT_S = 2;
/** And the planet's row stands as far round from the system's as it did at the last reading, to this (the picture's time is not exact). */
const TURNED_M = 50;
/** Nobody is further under a body's radius than this: valleys and caves are shallower. */
const DEPTH = { share: 0.02, least: 5000 };
/** An older reading says nothing about this one. */
const PAIR_MS = 5000;
/** For this long after a reading that was taken, one that can be reached from it is taken on its own. */
const HOLD_MS = 20_000;
/** For this long after one, a row with unreadable characters is completed from it. */
const FILL_MS = 10_000;
/** Once the way of travel is known from two readings, this much of the distance covered since is left open. */
const DRIFT = 0.3;
/** A completed digit may be this far off, metres: the two rows then agree less closely. */
const FILLED_M = 12;
/** What only one printing gave counts this close to where the speed says the ship is; further, both must have it. */
const FORESEEN_M = 10;
/** Unreadable digits of one number that may be made out there. */
const OPEN_FORESEEN = 4;

const distance = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

export type Taken = {
  /** The position in the system's frame, as the rest of the app wants it. */
  p: Vec;
  /** From the system's row alone (no planet's row: a station in orbit, or that row covered), as /showlocation says it. */
  bare: boolean;
  /** The system's row, completed where it had to be. */
  root: Vec;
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

/** What telemetry says beside a look. `fastest`: the highest speed since the last reading that was taken, m/s. */
export type Flown = { altitude: number | null; climb: number | null; fastest: number };

/** How far round the planet's row stands from where our own sums put the system's row, radians. */
const turned = (n: Seen) => Math.atan2(n.local!.y, n.local!.x) - Math.atan2(n.own!.y, n.own!.x);

/**
 * Whether a reading that came out whole can be taken without a second, however long after `good`. The game's altitude
 * has to agree with its height, and it has to be reachable. The height and the two rows' own comparison leave the way
 * round the planet open, so the planet's row also has to stand to the system's as it did before.
 */
function alone(good: Seen, n: Seen, height: number, flown: Flown): boolean {
  if (flown.altitude === null || !n.local || !n.own || !good.local || !good.own || good.body !== n.body || n.at <= good.at) return false;
  if (Math.abs(flown.altitude - height) > HEIGHT_M + Math.abs(flown.climb ?? 0) * HEIGHT_S) return false;
  const round = turned(n) - turned(good);
  if (Math.abs(Math.atan2(Math.sin(round), Math.cos(round))) * Math.hypot(n.local.x, n.local.y) > TURNED_M) return false;
  return distance(good.local, n.local) <= (Math.max(flown.fastest, n.speed) * SPEED_ROOM * (n.at - good.at)) / 1000 + SLACK_M;
}

/** Whether `b` can be reached from `a`, judged by what would be taken from `b`. */
const near = (a: Seen, b: Seen) => {
  if (a.body !== b.body) return false;
  const reach = (Math.max(a.speed, b.speed) * SPEED_ROOM * (b.at - a.at)) / 1000 + SLACK_M;
  // on the ground: in the system's frame a standing ship moves by hundreds of metres a second, a station does not.
  // A planet's row is taken only beside another planet's row: nothing of the system's rows says where on the circle it is
  if (b.local) return !!a.local && distance(a.local, b.local) <= reach;
  return (!!a.own && !!b.own && distance(a.own, b.own) <= reach) || distance(a.root, b.root) <= reach;
};

export class HudCheck {
  #last: Seen | null = null;
  /** The last one taken, and the one before it. */
  #good: Seen | null = null;
  #older: Seen | null = null;
  why: Why = 'no row';

  forget(): void {
    this.#last = this.#good = this.#older = null;
  }

  /**
   * Where a row should read now, by the last one taken: how far on by the way it was going, and how far off that may
   * be. `of`: which of the place's three forms.
   */
  #expect(at: number, speed: number, of: 'root' | 'local' | 'own'): { was: Vec; reach: number } | null {
    const good = this.#good, older = this.#older;
    const here = good?.[of];
    if (!good || !here || at - good.at > FILL_MS) return null;
    const s = (at - good.at) / 1000, pace = Math.max(good.speed, speed);
    const before = older?.[of];
    if (!before || older.body !== good.body || good.at - older.at > PAIR_MS || good.at <= older.at) return { was: here, reach: pace * SPEED_ROOM * s + SLACK_M };
    const k = (at - good.at) / (good.at - older.at);
    const was = { x: here.x + (here.x - before.x) * k, y: here.y + (here.y - before.y) * k, z: here.z + (here.z - before.z) * k };
    return { was, reach: pace * DRIFT * s + SLACK_M };
  }

  #no(why: Why): null {
    this.why = why;
    return null;
  }

  /** What to take, or null (`why` says why). `speed`: from telemetry, metres a second; null on foot. */
  accept(hud: Pick<Hud, 'root' | 'zones' | 'loose'> & { sure?: boolean }, at: number, speed: number | null, system: string | null, flown?: Flown): Taken | null {
    let { root, sure = false, zones } = hud;
    /** Both printings of the system's row came out whole and the same. */
    const exact = sure && !hud.loose?.root;
    let within = SAME_PLACE_M;
    // what did not come out whole, completed from the reading a moment ago
    const text = hud.loose?.root, anchor = this.#good;
    /** Where the reading was expected, as a place in the system's frame. */
    let foreseen: Vec | null = null;
    if (anchor && (!root || !exact)) {
      const body = anchor.body ? ALL_BODIES.find((b) => b.id === anchor.body) : null;
      if (text) {
        // in the system's frame a place on a turning body moves: expected on the ground, then turned to now
        const on = body ? this.#expect(at, speed ?? 0, 'own') : this.#expect(at, speed ?? 0, 'root');
        if (on) {
          let was = on.was;
          if (body) {
            const r = Math.hypot(was.x, was.y, was.z);
            was = pointOf(body, { lat: deg(Math.asin(was.z / r)), lon: deg(Math.atan2(was.y, was.x)), height: r - body.radius }, at);
          }
          foreseen = was;
          // the two laid over each other, and each by itself (junk of one does not spoil the other): all must agree
          const all = [text.text, ...text.rows];
          let found = all.map((t) => fill(t, was, on.reach)).filter((f) => !!f);
          // right where it was expected to be, more that stayed open has only one value
          if (!found.length) found = all.map((t) => fill(t, was, FORESEEN_M, OPEN_FORESEEN)).filter((f) => !!f);
          const got = found[0];
          // alone it decides (no planet's row) only when the two printings nowhere say different digits
          if (got && found.every((f) => distance(f.p, got.p) < 1) && (!root || distance(got.p, root) < 1)) {
            root = got.p;
            if (found.every((f) => f.filled)) within = FILLED_M;
            sure = !text.differ;
          }
        }
      }
    }
    if (!root) return this.#no('no row');
    // a large digit that stands in one printing only may be wrong by hundreds of metres and still be within reach
    if (sure && !exact && !confirmed(text?.rows ?? [], root) && !(foreseen && distance(root, foreseen) <= FORESEEN_M)) sure = false;
    const body = bodyAt(root, system);
    // a large row that is neither the system's place nor the body's: one of the two is misread. With the system's
    // place read the same in both its rows, it is the other one.
    const odd = zones.filter((z) => Math.hypot(z.x, z.y, z.z) > LARGE_M && distance(z, root) > FRAMES_M);
    const contradicted = !sure && (body
      ? !!odd.length && !planetRow(root, zones, body, FRAMES_M)
      : odd.some((z) => ALL_BODIES.some((b) => (!system || b.system === system) && Math.abs(Math.hypot(z.x, z.y, z.z) / b.radius - 1) < 0.02)));
    if (contradicted) {
      this.#last = null;
      return this.#no('contradiction');
    }
    let taken: Taken = { p: root, bare: true, at: null, root };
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
      local = planetRow(root, zones, body, within);
      if (local) {
        const length = Math.hypot(local.x, local.y, local.z);
        const p = pointOf(body, { lat: deg(Math.asin(local.z / length)), lon: deg(Math.atan2(local.y, local.x)), height: length - body.radius }, at);
        taken = { p, bare: false, at: { body, local, fromCentre }, root };
      } else taken = { p: root, bare: true, at: { body, local: own, fromCentre }, root };
    }
    // nothing but the system's row to go by: only when both its printings were read and agree
    if (taken.bare && !sure) return this.#no('one row');
    const now: Seen = { root, local, own, body: body?.id ?? '', at, speed: speed ?? 0 };
    const good = this.#good && at - this.#good.at <= HOLD_MS ? this.#good : null;
    // with nothing carried (the first reading, after a jump) only rows that agree digit for digit count, none completed
    if (!good && !exact) return this.#no('one row');
    const before = this.#last && at - this.#last.at <= PAIR_MS ? this.#last : null;
    this.#last = now;
    // from the last one taken; away from it only on two whole readings in a row that agree
    const reached = (n: Seen) => (good && near(good, n)) || (exact && before && near(before, n));
    let as = now;
    // after a gap, one whole reading that telemetry bears out
    if (!good && exact && !taken.bare && flown && this.#good && alone(this.#good, now, spotOn(body!, root, at).height, flown)) {
      this.#older = this.#good;
      this.#good = now;
      return taken;
    }
    // a planet's row with no second one to stand beside: the system's rows alone, where they vouch for themselves
    if (!reached(as) && !taken.bare && sure) {
      as = { ...now, local: null };
      taken = { p: root, bare: true, at: { body: taken.at!.body, local: own!, fromCentre: taken.at!.fromCentre }, root };
    }
    if (reached(as)) {
      this.#older = this.#good;
      this.#good = now;
      return taken;
    }
    return this.#no(good || before ? 'too far' : 'first');
  }
}
