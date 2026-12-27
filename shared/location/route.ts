/**
 * A route from the website's Map page to the step line under the compass. The page works out the steps and their
 * words; the app checks every field, says how far and which way from its own position, and moves the steps on by
 * what the game says. Pure; nothing here ever goes to a server.
 */
import { bearing, bodyById, groundDistance, pointOf, type Vec } from './geo';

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
export type StepKind = 'quantum' | 'gate' | 'descend' | 'ground' | 'arrive';
export type TargetKind = 'place' | 'ground' | 'space' | 'person';
export type RouteStep = { kind: StepKind; say: string; to: RouteSpot; match?: string[] };
export type Route = { v: 1; id: string; rev: number; target: RouteSpot & { kind: TargetKind }; steps: RouteStep[] };
export type RouteStatus = 'running' | 'arrived' | 'ended';

export const MAX_BYTES = 4096;
export const MAX_STEPS = 8;

const SYSTEMS = ['stanton', 'pyro', 'nyx'];
const STEP_KINDS = ['quantum', 'gate', 'descend', 'ground', 'arrive'];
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
  /** The quantum jump the game says has just ended at its goal (never one broken off): when, and the goal's names. */
  arrived?: { at: number; names: string[] } | null;
  now: number;
  /** Telemetry is live. */
  telemetry: boolean;
  system: string | null;
  /** The game's own names of where the player is (ids and labels). */
  path: string[];
  jump: { phase: 'idle' | 'aligning' | 'travelling'; distance: number | null; eta: number | null; spool?: number };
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
  /** See RouteView.getting. */
  auto?: string;
};

/** How near counts as there, metres. */
export const NEAR = { quantum: 100_000, ground: 200, arrive: 1000, below: 5000 };
/** A gate or a last stretch shows its key after this long. */
export const CONFIRM_MS = 5000;
/** Without a position for this long it is called lost; the game itself goes silent for a few seconds. */
export const LOST_MS = 5000;

const pointAt = (s: RouteSpot, now: number): Vec => (s.space ? s.space : pointOf(bodyById(s.body!)!, { lat: s.lat!, lon: s.lon!, height: s.alt ?? 0 }, now));
const dist3 = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const onPath = (step: RouteStep, path: string[]) => !!step.match?.some((m) => path.some((p) => same(p, m)));

export type RouteView = {
  id: string;
  stage: 'set' | 'spooling' | 'aligning' | 'jumping' | 'go' | 'off' | 'lost' | 'arrived' | 'ended';
  /** 0-based, of `of`. */
  step: number;
  of: number;
  kind: StepKind;
  say: string;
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
  /** The game may not say when this step is over: name the key. */
  confirm: boolean;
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
  /** A jump has ended or a try is under way: not lost. */
  fetching?: boolean;
  /** The automatic /showlocation will get it; the words are what is in the way ('' = nothing). Absent = it won't. */
  getting?: string;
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

  /** When the step being flown began (or the route was set). */
  get stepSince(): number {
    return this.#stepSince;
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
    this.#jumped = this.#arrivedJump = false;
    this.#noPositionSince = this.#lastDistance = null;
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
    this.#jumped = this.#arrivedJump = false;
    this.#noPositionSince = this.#lastDistance = null;
    this.#stepSince = now;
  }

  /** True when the step is over by what the game says. */
  #done(step: RouteStep, i: RouteInput): boolean {
    const to = step.to;
    // a point in open space may come without a system: taken as the telemetry's, or the step's
    const me = i.me && (i.me.system || i.system || to.system) === to.system ? i.me : null;
    switch (step.kind) {
      case 'quantum': {
        // the game's own word, with no reading needed: the jump begun for this step ended at what this step flies to
        const goal = [...(step.match ?? []), to.name, ...(to.place ? [to.place] : [])];
        if (i.arrived && i.arrived.at >= this.#stepSince && i.arrived.names.some((n) => goal.some((g) => same(n, g)))) return true;
        // there already, or a jump that ended and something says it ended there
        if (onPath(step, i.path) && i.jump.phase !== 'travelling') return true;
        return this.#arrivedJump && !!me && me.fixAt > this.#stepSince && (dist3(me.point, pointAt(to, i.now)) < NEAR.quantum || (!!to.body && me.bodyId === to.body));
      }
      case 'gate':
        return i.system === to.system && (!step.match || onPath(step, i.path));
      case 'descend':
        return !!me && me.bodyId === to.body && me.height < NEAR.below;
      case 'ground':
        return !!me && me.bodyId === to.body && me.error < NEAR.ground && groundDistance(me, { lat: to.lat!, lon: to.lon! }, bodyById(to.body!)!.radius) < NEAR.ground;
      case 'arrive':
        return !!me && !me.estimate && dist3(me.point, pointAt(to, i.now)) < NEAR.arrive;
    }
  }

  advance(i: RouteInput): void {
    if (this.status !== 'running') return;
    if (i.jump.phase === 'travelling') this.#jumped = true;
    else if (this.#jumped) this.#arrivedJump = true;
    // at most the steps there are: two may be over at once
    for (let n = 0; n < this.route.steps.length && this.status === 'running' && this.#done(this.route.steps[this.index], i); n++) this.next(i.now);
  }

  view(i: RouteInput): RouteView {
    const step = this.route.steps[this.index];
    const to = step.to;
    const out: RouteView = {
      id: this.route.id, stage: 'go', step: this.index, of: this.route.steps.length, kind: step.kind, say: step.say,
      target: this.route.target.name, distance: null, bearing: null, rise: null, seconds: null, needsReading: false,
      targetPlace: this.route.target.body ? (bodyById(this.route.target.body)?.name ?? '') : '',
      to: to.name, toSystem: to.system, from: i.system ?? '', targetBearing: null, spool: i.jump.spool ?? 0,
      confirm: this.#arrivedJump || ((step.kind === 'gate' || step.kind === 'arrive') && i.now - this.#stepSince >= CONFIRM_MS),
    };
    const target = this.route.target;
    if (i.me && target.body === i.me.bodyId) out.targetBearing = bearing(i.me, { lat: target.lat!, lon: target.lon! });
    if (this.status !== 'running') return { ...out, stage: this.status };
    const me = i.me && (i.me.system || i.system || to.system) === to.system ? i.me : null;
    if (this.#off(step, i)) {
      // no wrong step: only the way to the target
      const t = i.me && i.me.system === target.system ? i.me : null;
      const overGround = !!t && !!target.body && t.bodyId === target.body;
      const distance = !t ? null : overGround ? groundDistance(t, { lat: target.lat!, lon: target.lon! }, bodyById(target.body!)!.radius) : dist3(t.point, pointAt(target, i.now));
      return { ...out, stage: 'off', distance, bearing: overGround ? out.targetBearing : null, confirm: false };
    }
    if (step.kind === 'quantum') {
      if (i.jump.phase === 'travelling') return { ...out, stage: 'jumping', distance: i.jump.distance, seconds: i.jump.eta };
      out.stage = i.jump.phase === 'aligning' ? 'aligning' : out.spool > 0 && out.spool < 100 ? 'spooling' : 'set';
    }
    if (me) {
      const overGround = step.kind === 'ground' && me.bodyId === to.body;
      out.distance = overGround ? groundDistance(me, { lat: to.lat!, lon: to.lon! }, bodyById(to.body!)!.radius) : dist3(me.point, pointAt(to, i.now));
      if (overGround) {
        out.bearing = bearing(me, { lat: to.lat!, lon: to.lon! });
        out.rise = (to.alt ?? 0) - me.height;
        if (i.speed !== null && i.speed > 20) out.seconds = out.distance / i.speed;
      }
      this.#noPositionSince = null;
      this.#lastDistance = out.distance;
      return out;
    }
    if (i.fetching && !i.me && i.jump.phase === 'idle' && (step.kind !== 'quantum' || this.#arrivedJump)) return { ...out, fetching: true };
    // no position: between bodies that is how it is; on the way over the ground it is lost after a while
    if (step.kind === 'quantum' || step.kind === 'gate') return out;
    this.#noPositionSince ??= i.now;
    if (i.now - this.#noPositionSince < LOST_MS) return { ...out, distance: this.#lastDistance };
    return { ...out, stage: 'lost', distance: this.#lastDistance, needsReading: i.telemetry, ...(i.auto === undefined ? {} : { getting: i.auto }) };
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
