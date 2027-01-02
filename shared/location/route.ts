/**
 * A route from the website's Map page to the step line under the compass. The page works out the steps and their
 * words; the app checks every field, says how far and which way from its own position, and moves the steps on by
 * what the game says. Pure; nothing here ever goes to a server.
 */
import { bearing, bodyAt, bodyById, groundDistance, placeHeight, pointOf, straightDistance, type Vec, rad } from './geo';

export type RouteSpot = {
  name: string;
  system: 'stanton' | 'pyro' | 'nyx';
  place?: string;
  body?: string;
  lat?: number;
  lon?: number;
  alt?: number;
  space?: Vec;
};
export type StepKind = 'climb' | 'quantum' | 'gate' | 'descend' | 'ground' | 'arrive';
export type TargetKind = 'place' | 'ground' | 'space' | 'person';
export type RouteStep = { kind: StepKind; say: string; to: RouteSpot; match?: string[] };
export type Route = { v: 1; id: string; rev: number; target: RouteSpot & { kind: TargetKind }; steps: RouteStep[] };
export type RouteStatus = 'running' | 'arrived' | 'ended';

export const MAX_BYTES = 32_768;
export const MAX_STEPS = 64;
/** Told to the page: what this app takes. An app that says nothing takes 8 steps, 4096 bytes and no 'climb'. */
export const TAKES = { steps: MAX_STEPS, bytes: MAX_BYTES, climb: true } as const;

const SYSTEMS = ['stanton', 'pyro', 'nyx'];
const STEP_KINDS = ['climb', 'quantum', 'gate', 'descend', 'ground', 'arrive'];
const TARGET_KINDS = ['place', 'ground', 'space', 'person'];

class Bad extends Error {}
const bad = (): never => {
  throw new Bad();
};
const object = (x: unknown): Record<string, unknown> => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : bad());
/** Cut to its limit, control characters taken out; empty is no string. */
const text = (x: unknown, max: number): string => (typeof x === 'string' && x.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, '').trim().slice(0, max)) || bad();
const number = (x: unknown, min: number, max: number): number => (typeof x === 'number' && Number.isFinite(x) && x >= min && x <= max ? x : bad());
const oneOf = <T extends string>(x: unknown, list: string[]): T => (typeof x === 'string' && list.includes(x) ? (x as T) : bad());

function spot(raw: unknown): RouteSpot {
  const s = object(raw);
  const out: RouteSpot = { name: text(s.name, 80), system: oneOf(s.system, SYSTEMS) };
  if (s.place !== undefined) out.place = text(s.place, 80);
  if (s.body !== undefined) {
    out.body = text(s.body, 40);
    if (!bodyById(out.body)) bad();
    out.lat = number(s.lat, -90, 90);
    out.lon = number(s.lon, -180, 180);
    if (s.alt !== undefined) out.alt = number(s.alt, -20_000, 5_000_000);
  } else {
    const p = object(s.space);
    out.space = { x: number(p.x, -1e11, 1e11), y: number(p.y, -1e11, 1e11), z: number(p.z, -1e11, 1e11) };
  }
  return out;
}

/** The whole route as the page sent it, checked; null = refused as a whole. */
export function sanitizeRoute(raw: unknown): Route | null {
  try {
    if (JSON.stringify(raw)?.length > MAX_BYTES) return null;
    const r = object(raw);
    if (r.v !== 1 || typeof r.id !== 'string' || !/^[a-z0-9-]{8,40}$/.test(r.id)) return null;
    const steps = Array.isArray(r.steps) && r.steps.length >= 1 && r.steps.length <= MAX_STEPS ? r.steps : bad();
    return {
      v: 1,
      id: r.id,
      rev: number(r.rev, 1, 1e9),
      target: { ...spot(r.target), kind: oneOf<TargetKind>(object(r.target).kind, TARGET_KINDS) },
      steps: steps.map((raw) => {
        const s = object(raw);
        const step: RouteStep = { kind: oneOf<StepKind>(s.kind, STEP_KINDS), say: text(s.say, 60), to: spot(s.to) };
        if (s.match !== undefined) step.match = (Array.isArray(s.match) && s.match.length <= 6 ? s.match : bad()).map((m) => text(m, 80));
        return step;
      }),
    };
  } catch {
    return null;
  }
}

/** What the game and our own position say at this moment. */
export type RouteInput = {
  now: number;
  /** Telemetry is live. */
  telemetry: boolean;
  system: string | null;
  /** The game's own names of where the player is (ids and labels). */
  path: string[];
  jump: {
    phase: 'idle' | 'aligning' | 'travelling';
    distance: number | null;
    eta: number | null;
    spool?: number;
    /** The game's own word for how the last jump went, and where it was to (often not said). */
    trip?: { stage: string; target: { id: string; name: string } | null } | null;
  };
  me: {
    system: string;
    bodyId: string | null;
    lat: number;
    lon: number;
    height: number;
    /** Where that is in the system's frame. */
    point: Vec;
    error: number;
    /** False: the reading itself. */
    estimate: boolean;
    fixAt: number;
  } | null;
  speed: number | null;
  /** A jump has just ended, or a try is under way. */
  fetching?: boolean;
  /** The automatic /showlocation will get a position; absent = it won't. */
  auto?: string;
  /** What it is waiting on, in the log's words; '' = nothing. */
  why?: string;
  /** Automatic position is off, or has stopped after two tries without an answer: only the player can get a reading. */
  byHand?: boolean;
  /** The last automatic try brought no answer and another one is to come. */
  silent?: boolean;
  /** Not in a vehicle. */
  foot?: boolean;
  /** The ship is on the ground. */
  landed?: boolean;
  /** Height over the ground below, metres, from the ship's own radar; null when it says none. */
  above?: number | null;
};

/** This far above where it began, a climb away is done. */
export const CLIMBED_M = 5000;
/** How near counts as there, metres. */
export const NEAR = { quantum: 100_000, ground: 200, ship: 300, arrive: 1000, below: 5000 };
/** A distance says "arrived" only with a reading this recent: the carried point can be well off its ± by then. */
export const ARRIVE_FIX_MS = 45_000;
/** Standing there with an older one and nothing answering for this long: taken as there, not waited for without end. */
export const ARRIVE_WAIT_MS = 20_000;
/** Slower than this is standing, m/s. */
const STILL = 1;
/** A named site is several hundred metres wide: there at any speed, or a little farther out when stopping. */
export const SITE = { there: 500, stopping: 1000, slow: 20 };
/**
 * The key is a last resort: named only when nothing asks for a reading by itself any more, this long after the step
 * could have ended.
 */
export const CONFIRM_MS = 60_000;
/** Without a position for this long it is called lost; the game itself goes silent for a few seconds. */
export const LOST_MS = 5000;
/** A position asked for takes this long at most before the box says what is in the way. */
export const SAY_WHY_MS = 20_000;
/** A jump with no destination said counts as this step's when its length is this near the step's distance. */
export const SAME_LENGTH = 0.1;
/** The reason that is never shown: whoever reads the box is looking at the game. */
export const AWAY = 'game not in front';

const CHECKING = 'Checking your position';
const HELP: Record<string, string> = {
  // on its own it never asks for anything to be let go: only their own key does
  'keys in use': CHECKING,
  'menu open': 'Close the menu in the game',
  // guessed from keys, so nothing to close is named
  'menu or map probably open': CHECKING,
  'chat probably open': CHECKING,
  'chat hidden (F12)': CHECKING,
  'console probably open': CHECKING,
  'camera mode': CHECKING,
  'caps lock': 'Turn Caps Lock off',
  'the clipboard holds something that could not be put back': "Copy some text: your clipboard can't be given back",
};
const BY_HAND = 'Type /showlocation';

/** Metres above the body's radius; undefined when nobody knows (height 0 is not the ground). */
const heightOf = (s: RouteSpot) => s.alt ?? placeHeight(s.place);
export const pointAt = (s: RouteSpot, now: number): Vec => (s.space ? s.space : pointOf(bodyById(s.body!)!, { lat: s.lat!, lon: s.lon!, height: heightOf(s) ?? 0 }, now));
/** Over the ground at the height of the spot, for the arrival limits: on Delamar the radius is far off the ground. */
const atGround = (me: { lat: number; lon: number; height: number }, to: RouteSpot) =>
  groundDistance(me, { lat: to.lat!, lon: to.lon! }, bodyById(to.body!)!.radius + (heightOf(to) ?? me.height));
/** The distance that is shown: a straight line, as the game's own marker counts it. */
const shownDistance = (me: { lat: number; lon: number; height: number }, to: RouteSpot) =>
  straightDistance(me, { lat: to.lat!, lon: to.lon!, height: heightOf(to) }, bodyById(to.body!)!.radius);
const dist3 = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const onPath = (step: RouteStep, path: string[]) => !!step.match?.some((m) => path.some((p) => same(p, m)));
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
/** Is the game's jump destination where this step ends? */
const jumpsTo = (step: RouteStep, t: { id: string; name: string }) => {
  const wanted = [step.to.name, step.to.place ?? '', ...(step.match ?? [])].map(plain).filter(Boolean);
  return [t.id, t.name].map(plain).some((n) => !!n && wanted.includes(n));
};
/** The planet or moon this spot is itself (not something near it). */
const bodyItself = (s: RouteSpot) => {
  const b = s.space ? bodyAt(s.space, s.system) : null;
  return b && dist3(s.space!, b.centre) < b.radius ? b.id : null;
};

export type RouteView = {
  id: string;
  stage: 'set' | 'spooling' | 'aligning' | 'jumping' | 'go' | 'off' | 'lost' | 'arrived' | 'ended';
  /** 0-based, of `of`. */
  step: number;
  of: number;
  kind: StepKind;
  say: string;
  /** What the step after this one says; '' on the last. */
  then: string;
  target: string;
  /** The body the target is on, by name; '' elsewhere. */
  targetPlace: string;
  /** Where this step ends. */
  to: string;
  toSystem: string;
  /** The player's system; '' when not said. */
  from: string;
  /** Compass degrees to the route's target, when both are on one body. */
  targetBearing: number | null;
  /** 0..100 */
  spool: number;
  /** The game did not say this step is over and no reading is to come by itself: name the key. */
  confirm: boolean;
  /** The step may be over, and a reading that tells is being got. */
  checking?: boolean;
  /** Landed and the last try brought no answer: no order from the old estimate. */
  unanswered?: boolean;
  /** Metres; null = not known. */
  distance: number | null;
  /** Compass degrees to the step's end, only over the ground. */
  bearing: number | null;
  /** Metres the step's end is above (+) or below the player. */
  rise: number | null;
  /** Seconds left, when it can be said. */
  seconds: number | null;
  /** True in 'lost': the game is there, a reading is what is missing. */
  needsReading: boolean;
  /**
   * No position, and nothing lost: the step stands and a reading is to come. `busy`: it comes by itself. `line`: what
   * helps, only once it has taken long ('' = nothing to say).
   */
  waiting?: { busy: boolean; line: string };
  /** Said instead of the box's second line: what became of the route key. */
  note?: string;
  /** Why a reading that is long due is still not asked for. */
  why?: string;
  /** Not in a vehicle. */
  foot?: boolean;
  /** At the named site this step goes to: a direction to a point among buildings says nothing. */
  near?: boolean;
};

/** Two steps that read the same to the player: only their numbers may differ. */
const alike = (a: RouteStep, b: RouteStep) => a.kind === b.kind && a.say === b.say && a.to.name === b.to.name && a.to.system === b.to.system;

export class RouteRun {
  index = 0;
  status: RouteStatus = 'running';
  #jumped = false;
  #arrivedJump = false;
  #noPositionSince: number | null = null;
  #lastDistance: number | null = null;
  #stepSince = 0;
  /** Since when the carried point has been at the step's end on a reading too old to say so. */
  #oldNear: number | null = null;
  /** And since when, like that, the player has been standing. */
  #stoodSince: number | null = null;
  /** When the jump that may have ended this step was over. */
  #jumpOverAt: number | null = null;
  /** Of the jump under way or just ended: its length, and how far this step's end was when it began. */
  #jumpLength: number | null = null;
  #jumpGap: number | null = null;
  #line = '';
  /** The last jump was broken off or went elsewhere: nothing has arrived. */
  #missed = false;
  /** A jump has been made and no position seen since. */
  #afterJump = false;

  /** When the step being flown began (or the route was set). */
  get stepSince(): number {
    return this.#stepSince;
  }

  /** Since when a reading could say this step is over: its begin, the end of its jump, or being there on an old one. */
  get doubtSince(): number {
    return this.#oldNear ?? this.#jumpOverAt ?? this.#stepSince;
  }

  constructor(public route: Route, now: number) {
    this.#stepSince = now;
  }

  /** A new rev of this route. Steps that only moved keep their place; the current step keeps what was seen of it. */
  update(route: Route, now: number): void {
    const old = this.route.steps;
    const current = old[this.index];
    const unchanged = route.target.name === this.route.target.name && route.steps.length === old.length && route.steps.every((s, i) => alike(s, old[i]));
    this.route = route;
    if (unchanged) return;
    this.index = 0;
    if (alike(route.steps[0], current)) return;
    this.#fresh(now);
  }

  /** Where the ship stood from the last target at the look before. */
  #was: { from: Vec; at: number } | null = null;

  /** A step begins: nothing seen of the one before counts for it. */
  #fresh(now: number): void {
    this.#afterJump ||= this.#jumped;
    this.#jumped = this.#arrivedJump = false;
    this.#noPositionSince = this.#lastDistance = this.#jumpLength = this.#jumpGap = null;
    this.#line = '';
    this.#missed = false;
    this.#jumpOverAt = this.#oldNear = this.#stoodSince = this.#was = null;
    this.#stepSince = now;
  }

  /** The player left the steps: another system than this one expects, or elsewhere after the jump. */
  #off(step: RouteStep, i: RouteInput): boolean {
    if (i.jump.phase === 'travelling') return false;
    // before a gate the player is still where the step before ended
    const from = step.kind === 'gate' ? this.route.steps[this.index - 1]?.to.system : undefined;
    if (i.system && i.system !== step.to.system && (step.kind !== 'gate' || (!!from && i.system !== from))) return true;
    return step.kind === 'quantum' && this.#arrivedJump && !!i.me && i.me.fixAt > this.#stepSince;
  }

  /** The key, or a step the game confirms. */
  next(now: number): void {
    if (this.status !== 'running') return;
    if (this.index + 1 >= this.route.steps.length) this.status = 'arrived';
    else this.index++;
    this.#fresh(now);
  }

  /** A site of our list, not the player's own marker or a person. */
  #named(step: RouteStep): boolean {
    return step.kind === 'ground' && !!step.to.place && this.route.target.kind !== 'person';
  }

  /** How far over the ground from the step's end, when on its body and not high above it. */
  #fromSite(to: RouteSpot, me: NonNullable<RouteInput['me']>): number | null {
    const h = heightOf(to);
    if (me.bodyId !== to.body || (h !== undefined && me.height - h > NEAR.below)) return null;
    return atGround(me, to);
  }

  /** Metres from a step's end as east, north and up of it (or the system's axes out in space); null where that says nothing. */
  #from(to: RouteSpot, me: NonNullable<RouteInput['me']>): Vec | null {
    if (to.space) return { x: me.point.x - to.space.x, y: me.point.y - to.space.y, z: me.point.z - to.space.z };
    if (!to.body || me.bodyId !== to.body || to.lat === undefined || to.lon === undefined) return null;
    const end = { lat: to.lat, lon: to.lon }, d = atGround(me, to), way = rad(bearing(end, me)), h = heightOf(to);
    return { x: d * Math.sin(way), y: d * Math.cos(way), z: h === undefined ? 0 : me.height - h };
  }

  /**
   * A ship within 300 m of the last target, straight line, now or on the way there from the look before: at 200 m/s it
   * is past in three seconds. Without a height for the target it has to be under 300 m over the ground.
   */
  #shipAt(to: RouteSpot, me: NonNullable<RouteInput['me']>, i: RouteInput): boolean {
    const from = this.#from(to, me), was = this.#was;
    this.#was = from && { from, at: i.now };
    if (!from) return false;
    if (!to.space && heightOf(to) === undefined && !i.landed && !((i.above ?? Infinity) < NEAR.ship)) return false;
    let d = Math.hypot(from.x, from.y, from.z);
    if (was && i.now - was.at <= LOST_MS) {
      const x = from.x - was.from.x, y = from.y - was.from.y, z = from.z - was.from.z, length = Math.hypot(x, y, z);
      // only a way that can have been flown: a new reading may set the position far off at once
      if (length > 0 && length <= ((i.speed ?? 0) * 1.5 * (i.now - was.at)) / 1000 + 100) {
        const t = Math.max(0, Math.min(1, -(was.from.x * x + was.from.y * y + was.from.z * z) / (length * length)));
        d = Math.min(d, Math.hypot(was.from.x + t * x, was.from.y + t * y, was.from.z + t * z));
      }
    }
    return d <= NEAR.ship;
  }

  /** True when the step is over by what the game says. */
  #done(step: RouteStep, i: RouteInput): boolean {
    const to = step.to;
    // a point in open space may come without a system: taken as the telemetry's, or the step's
    const me = i.me && (i.me.system || i.system || to.system) === to.system ? i.me : null;
    // the last target, in a ship: 300 m is there, whatever kind it is; a reading may be old while the ± is that small
    const last = this.index + 1 >= this.route.steps.length;
    if (last && !i.foot && me && step.kind !== 'climb' && step.kind !== 'gate' && this.#shipAt(to, me, i)) return me.error <= NEAR.ship || this.#standingThere(i);
    switch (step.kind) {
      case 'climb': {
        // off the body; "Take off" also by height, a way round only ends with the jump
        if (!me) return false;
        if (me.bodyId !== to.body) return true;
        const h = heightOf(to);
        return step.say.startsWith('Take off') && h !== undefined && me.height - h > CLIMBED_M;
      }
      case 'quantum':
        // there already, or a jump that ended and something says it ended there
        if (onPath(step, i.path) && i.jump.phase !== 'travelling') return true;
        if (this.#jumpEndedThere(step, i)) return true;
        return this.#arrivedJump && !!me && me.fixAt > this.#stepSince && (dist3(me.point, pointAt(to, i.now)) < NEAR.quantum || (!!me.bodyId && me.bodyId === (to.body ?? bodyItself(to))));
      case 'gate':
        // the log's change of system says it
        return i.system === to.system;
      case 'descend':
        return !!me && me.bodyId === to.body && me.height < NEAR.below;
      case 'ground': {
        const named = this.#named(step);
        // the game names the site
        if (named && (onPath(step, i.path) || i.path.some((x) => plain(x) === plain(to.name)))) return true;
        if (!me || me.bodyId !== to.body) return this.#there(false, me, i);
        if (!named && last && !i.foot) return this.#there(false, me, i);
        if (!named) return this.#there(me.error < NEAR.ground && atGround(me, to) < NEAR.ground, me, i);
        const d = this.#fromSite(to, me);
        const near = d !== null && me.error <= SITE.stopping && (d < SITE.there || (d < SITE.stopping && (!!i.landed || !!i.foot || (i.speed !== null && i.speed < SITE.slow))));
        return this.#there(near, me, i);
      }
      case 'arrive':
        return this.#there(!!me && !me.estimate && dist3(me.point, pointAt(to, i.now)) < NEAR.arrive, me, i);
    }
  }

  /** `near` by distance: it counts with a recent reading (in a ship also with a small ±), else as standing there. */
  #there(near: boolean, me: RouteInput['me'], i: RouteInput): boolean {
    if (!near || !me || i.now - me.fixAt <= ARRIVE_FIX_MS || (!i.foot && me.error <= NEAR.ship)) {
      this.#oldNear = this.#stoodSince = null;
      return near && !!me;
    }
    return this.#standingThere(i);
  }

  /** Near by distance but not surely: a reading is wanted, and standing there with none coming counts in the end. */
  #standingThere(i: RouteInput): boolean {
    this.#oldNear ??= i.now;
    if (!(i.landed || i.foot || (i.speed !== null && i.speed < STILL))) {
      this.#stoodSince = null;
      return false;
    }
    this.#stoodSince ??= i.now;
    return i.now - this.#stoodSince >= ARRIVE_WAIT_MS;
  }

  /** The game says the jump arrived (not broken off), and it was this step's: no reading needed. */
  #jumpEndedThere(step: RouteStep, i: RouteInput): boolean {
    const t = i.jump.trip;
    if (!this.#jumped || i.jump.phase === 'travelling' || t?.stage !== 'arrived') return false;
    if (t.target) return jumpsTo(step, t.target);
    // no destination said: a jump as long as the way to this step's end was
    const length = this.#jumpLength, gap = this.#jumpGap;
    return length !== null && gap !== null && gap > NEAR.quantum && Math.abs(length - gap) <= SAME_LENGTH * gap;
  }

  advance(i: RouteInput): void {
    if (this.status !== 'running') return;
    // a jump under way says the climb is over, and belongs to the step after it
    if (i.jump.phase === 'travelling' && this.route.steps[this.index].kind === 'climb') this.next(i.now);
    if (i.jump.phase === 'travelling') {
      if (!this.#jumped) {
        this.#jumpGap = this.#lastDistance;
        this.#jumpLength = null;
        this.#missed = false;
      }
      this.#jumped = this.#afterJump = true;
      this.#arrivedJump = false;
      this.#jumpOverAt = null;
      this.#jumpLength ??= i.jump.distance;
      // what was measured before a jump is nothing after it
      this.#lastDistance = this.#noPositionSince = null;
      this.#line = '';
    } else if (this.#jumped) {
      this.#arrivedJump = true;
      this.#jumpOverAt ??= i.now;
      const t = i.jump.trip, step = this.route.steps[this.index];
      // the game holds its word for a few seconds only: kept here
      if (t?.stage === 'interrupted' || (t?.stage === 'arrived' && t.target && step.kind === 'quantum' && !jumpsTo(step, t.target))) this.#missed = true;
    }
    // at most the steps there are: two may be over at once
    for (let n = 0; n < this.route.steps.length && this.status === 'running' && this.#done(this.route.steps[this.index], i); n++) this.next(i.now);
  }

  view(i: RouteInput): RouteView {
    const step = this.route.steps[this.index];
    const to = step.to;
    const out: RouteView = {
      id: this.route.id, stage: 'go', step: this.index, of: this.route.steps.length, kind: step.kind, say: step.say, then: this.route.steps[this.index + 1]?.say ?? '',
      target: this.route.target.name, distance: null, bearing: null, rise: null, seconds: null, needsReading: false,
      targetPlace: this.route.target.body ? (bodyById(this.route.target.body)?.name ?? '') : '',
      to: to.name, toSystem: to.system, from: i.system ?? '', targetBearing: null, spool: i.jump.spool ?? 0,
      confirm: false,
      ...(i.foot ? { foot: true } : {}),
    };
    const target = this.route.target;
    if (i.me && target.body === i.me.bodyId) out.targetBearing = bearing(i.me, { lat: target.lat!, lon: target.lon! });
    if (this.status !== 'running') return { ...out, stage: this.status };
    const me = i.me && (i.me.system || i.system || to.system) === to.system ? i.me : null;
    // may the step be over without the game having said so, with no reading since to tell?
    const jumpOver = this.#arrivedJump && !this.#missed;
    const unsure = (jumpOver || step.kind === 'gate' || step.kind === 'arrive') && !(i.me && i.me.fixAt > this.doubtSince);
    out.confirm = unsure && !!i.byHand && i.now - this.doubtSince >= CONFIRM_MS;
    if (jumpOver && unsure && !i.byHand && (i.auto !== undefined || !!i.fetching)) out.checking = true;
    // landed and the try for the place went unanswered: no order from the estimate from the air
    if (me && i.landed && i.silent && !i.byHand && step.kind !== 'quantum' && step.kind !== 'gate' && step.kind !== 'climb') {
      const distance = step.kind === 'ground' && me.bodyId === to.body ? shownDistance(me, to) : dist3(me.point, pointAt(to, i.now));
      return { ...out, distance, unanswered: true };
    }
    if (this.#off(step, i)) {
      // no wrong step: only the way to the target
      const t = i.me && i.me.system === target.system ? i.me : null;
      const overGround = !!t && !!target.body && t.bodyId === target.body;
      const distance = !t ? null : overGround ? shownDistance(t, target) : dist3(t.point, pointAt(target, i.now));
      return { ...out, stage: 'off', distance, bearing: overGround ? out.targetBearing : null, confirm: false };
    }
    if (step.kind === 'quantum') {
      if (i.jump.phase === 'travelling') return { ...out, stage: 'jumping', distance: i.jump.distance, seconds: i.jump.eta };
      out.stage = i.jump.phase === 'aligning' ? 'aligning' : out.spool > 0 && out.spool < 100 ? 'spooling' : 'set';
    }
    // getting away from somewhere has no distance to go
    if (step.kind === 'climb') return out;
    if (me) {
      const overGround = step.kind === 'ground' && me.bodyId === to.body;
      out.distance = overGround ? shownDistance(me, to) : dist3(me.point, pointAt(to, i.now));
      if (overGround) {
        out.bearing = bearing(me, { lat: to.lat!, lon: to.lon! });
        const h = heightOf(to);
        out.rise = h === undefined ? null : h - me.height;
        // "You're at ..." is as much a claim as "Arrived"
        if (this.#named(step) && (i.now - me.fixAt <= ARRIVE_FIX_MS || (!i.foot && me.error <= NEAR.ship)) && (this.#fromSite(to, me) ?? Infinity) < SITE.stopping) out.near = true;
        if (i.speed !== null && i.speed > 20) out.seconds = out.distance / i.speed;
      }
      this.#noPositionSince = null;
      this.#line = '';
      this.#afterJump = false;
      this.#lastDistance = out.distance;
      return out;
    }
    const coming = i.auto !== undefined || !!i.fetching;
    // no position: between bodies that is how it is, unless a jump has just ended and one is on its way
    if (step.kind === 'quantum' || step.kind === 'gate') {
      if (step.kind !== 'quantum' || !this.#arrivedJump || this.#missed || i.me || i.jump.phase !== 'idle' || !coming) return out;
      return { ...out, waiting: this.#waiting(i) };
    }
    this.#noPositionSince ??= i.now;
    // the game goes silent for a few seconds now and then
    if (this.#lastDistance !== null && i.now - this.#noPositionSince < LOST_MS) return { ...out, distance: this.#lastDistance };
    // nothing is coming and there is an old distance: that is lost. After a jump there is none.
    if (!i.telemetry || (!coming && !this.#afterJump)) return { ...out, stage: 'lost', distance: this.#lastDistance, needsReading: i.telemetry };
    return { ...out, distance: this.#lastDistance, needsReading: true, waiting: this.#waiting(i) };
  }

  #waiting(i: RouteInput): { busy: boolean; line: string } {
    this.#noPositionSince ??= i.now;
    const busy = i.auto !== undefined || !!i.fetching;
    // with another window in front the box stays as it was
    if (i.why !== AWAY) {
      if (!busy) this.#line = BY_HAND;
      else if (i.now - this.#noPositionSince >= SAY_WHY_MS) this.#line = HELP[i.why ?? ''] ?? '';
      else this.#line = '';
    }
    return { busy, line: this.#line };
  }
}

/** A person's route the page has not repeated for this long is over: it must never point at an old spot. */
export const PERSON_MS = 150_000;
/** At most two `set` a second. */
export const SET_GAP_MS = 500;

/** "Arrived" or "Route ended" stays this long. */
export const DONE_MS = 4000;

/** A route with no progress for this long is last week's: it must not stand in the game days later. */
export const ROUTE_KEEP_MS = 12 * 3600_000;
/** With the game closed there is nothing to follow: once a second is enough. */
export const IDLE_TICK_MS = 1000;
export const tickDue = (now: number, last: number, running: boolean): boolean => running || now - last >= IDLE_TICK_MS;

/** The one route the app holds. */
export class RouteHolder {
  run: RouteRun | null = null;
  #setAt = -Infinity;
  #heardAt = 0;
  #overSince: number | null = null;
  /** The last progress: the page set it, a step was done, or the game was running with it. */
  at = 0;
  #step = 0;

  /** `raw` null ends the route; 'unshared': the person stopped sharing, which is said for a moment. False: refused. */
  set(raw: unknown, now: number, why?: unknown): boolean {
    if (raw === null) {
      if (why === 'unshared' && this.run) this.#end(now);
      else this.run = null;
      return true;
    }
    if (now - this.#setAt < SET_GAP_MS) return false;
    const route = sanitizeRoute(raw);
    if (!route) return false;
    this.#setAt = this.#heardAt = now;
    const held = this.run?.route;
    this.at = now;
    // the same route said again keeps its step
    if (held && held.id === route.id && held.rev === route.rev) return true;
    if (held && held.id === route.id && this.run!.status === 'running') this.run!.update(route, now);
    else this.run = new RouteRun(route, now);
    this.#overSince = null;
    return true;
  }

  /** From a display on this PC (electron/modules/display/acts.ts), which cannot see a route to a person. */
  setFromDisplay(raw: unknown, now: number): 'ok' | 'bad' | 'soon' | 'person' {
    const held = this.run?.route;
    if (raw === null) {
      if (held?.target.kind === 'person') return 'person';
    } else {
      const route = sanitizeRoute(raw);
      // the held one in another version: an open Map page would put its own back
      if (!route || route.target.kind === 'person' || (held?.id === route.id && held.rev !== route.rev)) return 'bad';
    }
    return this.set(raw, now) ? 'ok' : 'soon';
  }

  #end(now: number): void {
    if (this.run!.status === 'running') this.run!.status = 'ended';
    this.#overSince ??= now;
  }

  /** What was kept over a restart of the app. */
  restore(raw: unknown, index: unknown, at: unknown, now: number): void {
    const route = sanitizeRoute(raw);
    if (!route || route.target.kind === 'person') return;
    if (typeof at !== 'number' || !Number.isFinite(at) || now - at >= ROUTE_KEEP_MS) return;
    this.at = Math.min(at, now);
    this.run = new RouteRun(route, now);
    if (typeof index === 'number' && Number.isInteger(index) && index > 0 && index < route.steps.length) this.run.index = index;
    this.#step = this.run.index;
  }

  /** Time passing: a person's route that went quiet ends, an old one is dropped, and what is over is let go. */
  tick(now: number, gameRunning = false): void {
    const run = this.run;
    if (!run) return;
    // asked before the game counts: a PC woken after a night's sleep has an old route, game or not
    if (now - this.at >= ROUTE_KEEP_MS) {
      this.run = null;
      return;
    }
    if (gameRunning || run.index !== this.#step) this.at = now;
    this.#step = run.index;
    if (run.status === 'running' && run.route.target.kind === 'person' && now - this.#heardAt >= PERSON_MS) this.#end(now);
    if (run.status !== 'running') {
      this.#overSince ??= now;
      if (now - this.#overSince >= DONE_MS) this.run = null;
    }
  }
}
