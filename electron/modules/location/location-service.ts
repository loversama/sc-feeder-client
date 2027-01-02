/**
 * Where the player is: their own /showlocation from the clipboard, carried on by telemetry. No Electron import.
 *
 * The clipboard is only looked at while the reading switch is on, the game runs and telemetry has been live for a
 * while. Text that is not exactly the game's coordinates line is dropped where it is read: never kept, logged or sent.
 * This file never writes the clipboard (the automatic /showlocation does, and gives the player's text back).
 */
import { carryOn, livePosition, SITE_M, siteCarry, startCarry, learnFrom, JUMP_TAIL_MS, type Carry, type Ended, type LivePosition, type Motion } from '../../../shared/location/carry';
import type { AfterSpot, PlaceKind } from '../../../shared/location/after-jump';
import { bodyById, groundDistance, nearestPlace, parseShowLocation, pointOf, rad, siteAt, siteNamed, spotOn, wrap180, type Site, type Vec } from '../../../shared/location/geo';
import { runTurns, type KeptTurns } from './learned-turns';

/** A reading is stamped when it is seen, and a second of turning is up to 700 m: look often. */
export const POLL_MS = 250;
/** Telemetry must have been live this long before the clipboard is looked at. */
export const SETTLE_MS = 20_000;
/** A silence of the telemetry this short is flown through on what it said last (the map page carries as long). */
export const BRIDGE_MS = 10_000;
/** Telemetry events after which what was said last no longer holds. */
export const ENDS_BRIDGE = new Set(['player_downed', 'player_dead', 'player_respawn', 'vehicle_exited']);
/** A frame or two missing is not yet a silence. */
const HEARD_MS = 1500;
/** A correction up to this far slides over in this long; a bigger one is shown at once. */
export const SLIDE_MAX_M = 2000;
export const SLIDE_MS = 1000;
/** In a ship, a place the game names does not replace a reading for this long (its ± may say it could be there). */
export const SITE_AFTER_MS = 10 * 60_000;
/** No city is wider than this from its middle: further off, one was carried there unseen (a tram, another's ship). */
export const CITY_M = 20_000;
/** A reading this far from a named place was taken before a jump there: the name wins. */
export const JUMPED_M = 100_000;
/** Two sites must say the same turn of a body this closely before it is used, degrees. */
export const TURN_AGREES_DEG = 0.2;
/** A reading at a site the game did not name only counts when it agrees this closely, degrees. */
export const CONFIRMS_DEG = 0.1;
/** Read off the display: two looks at a body's turn this far apart that agree this closely, degrees. */
export const TURN_APART_MS = 30_000;
export const TURN_READ_DEG = 0.1;

export type LocationDeps = {
  readClipboard(): string;
  /** Goes up whenever anything is copied (Windows only). With it, the same line copied again is a new reading. */
  clipboardSeq?(): number | null;
  enabled(): boolean;
  gameRunning(): boolean;
  streaming(): boolean;
  /** What telemetry says now; null when there is none. */
  motion(now: number): Motion | null;
  /** 'stanton', 'pyro', 'nyx' when telemetry says, else null. */
  system(now: number): string | null;
  /** The names of where the game says the player is, outermost first. */
  places?(now: number): string[];
  /** A reading taken at a named site, less the site: degrees of latitude and longitude, never where. */
  onTurn?(body: string, latitude: number, longitude: number, used: boolean, unnamed?: boolean): void;
  /** The body's turn is off by this many degrees, by the display's own two rows. */
  onTurnRead?(body: string, degrees: number): void;
  /** A later reading says otherwise: what was kept for the body is thrown away. */
  onTurnDropped?(body: string): void;
  /** Where the turns read off the display are kept; without it for this run only. */
  turns?: KeptTurns;
  /** A new reading arrived on the clipboard. */
  onRead?(): void;
  /** The carried position has just ended, and why. */
  onEnded?(why: Ended): void;
  /** How good the carried position was when the next reading came: distances and times only, no place. */
  onReading?(r: { off: number; said: number; seconds: number; speed: number; course: boolean }): void;
  /** A reading after a jump's end was worked out: how far off that was and what was said, metres only. */
  onEstimate?(r: { off: number; said: number; kind: PlaceKind }): void;
  /** Every reading taken, as read: kept on this PC with the telemetry recording, to measure the carried position against. */
  onFix?(fix: Fix): void;
  now?(): number;
};

/** A reading, and what the app had carried to just before it. */
export type Fix = {
  x: number; y: number; z: number; at: number; system: string; body: string | null;
  carried: { at: number; fixAt: number; lat: number; lon: number; height: number; point: Vec; body: string | null; error: number; course: number | null } | null;
};

/** A position for the maps when there is no real one. */
export type Held = { position: LivePosition; point: Vec; kind: PlaceKind; near?: string[]; /** The last real reading. */ readAt: number; /** Where the game said the player was then. */ where: string[] };
export type OnMap = { position: LivePosition; point: Vec; kind?: PlaceKind; near?: string[]; carry?: Carry };

export class LocationService {
  #d: LocationDeps;
  #carry: Carry | null = null;
  #heard: { motion: Motion; at: number } | null = null;
  /**
   * Where the player could last be: the last real position on a body, or where a jump was worked out to end. For the
   * maps only, kept apart from the real one: no distance, step of a route or ask for a reading ever goes by it, and a
   * reading replaces it without a slide. It never moves and is dropped when the player leaves the body.
   */
  #held: Held | null = null;
  /** Where the estimate stood when a reading moved it, so that displays slide over instead of jumping. */
  #slide: { lat: number; lon: number; height: number; at: number } | null = null;
  #liveSince: number | null = null;
  /** The last coordinates line seen (nothing else is ever remembered), so one reading is taken once. */
  #line: Vec | null = null;
  /** False until the clipboard was looked at once since the gate opened: what lies there already is of unknown age. */
  #primed = false;
  #seq: number | null = null;
  #timer: NodeJS.Timeout | null = null;
  /** What each body's turn is off by, as first seen, and once two sites agree. */
  #turnSeen = new Map<string, { site: string; degrees: number }>();
  #turn = new Map<string, number>();
  /** Bodies whose turn a reading at a site without a name has confirmed. */
  #confirmed = new Set<string>();
  /** A first look at a body's turn through the display, and what two looks have settled. */
  #turnShown = new Map<string, { at: number; degrees: number }>();
  #kept: KeptTurns;
  /** The system last named by the game: in open space it does not always say. */
  #system: string | null = null;

  constructor(deps: LocationDeps) {
    this.#d = deps;
    this.#kept = deps.turns ?? runTurns();
  }

  start(): void {
    if (!this.#timer) this.#timer = setInterval(() => this.tick(), POLL_MS);
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer);
    this.#timer = null;
    this.forget();
  }

  forget(): void {
    this.quiet();
    this.#carry = this.#held = this.#line = this.#seq = null;
    this.#liveSince = null;
    this.#system = null;
    this.#primed = false;
  }

  /** One step (public for tests). */
  tick(): void {
    const now = this.#d.now?.() ?? Date.now();
    // The game closed: nothing about where the player was stays.
    if (!this.#d.gameRunning()) return this.forget();
    const streaming = this.#d.streaming();
    if (!streaming) {
      this.#liveSince = null;
      this.#primed = false;
      return;
    }
    this.#liveSince ??= now;
    const motion = this.said(now);
    if (this.#carry && motion) {
      const before = this.#carry.ended;
      this.#carry = carryOn(this.#carry, motion, now);
      if (!before && this.#carry.ended) this.#d.onEnded?.(this.#carry.ended);
    }
    if (!this.#d.enabled()) {
      this.#carry = this.#held = this.#line = null;
      this.#primed = false;
      return;
    }
    this.#systemNow(now);
    this.#atSite(now);
    if (now - this.#liveSince >= SETTLE_MS) this.#look(now);
    this.#keep(now);
  }

  /** A place the game names since, that the kept position cannot be: it names neither the body nor less than before. */
  #outdated(held: Held, now: number): boolean {
    const names = this.#d.places?.(now) ?? [];
    const plain = (x: string) => x.trim().toLowerCase();
    const body = plain(held.position.bodyName);
    return !!names.length && !names.some((x) => plain(x) === body) && !names.every((x, i) => plain(x) === plain(held.where[i] ?? ''));
  }

  #keep(now: number): void {
    const real = this.position();
    if (!real && this.#held && this.#outdated(this.#held, now)) this.#held = null;
    // its time is when it was last seen
    if (real?.bodyId) this.#held = { position: { ...real, estimate: true, fixAt: now }, point: this.#carry!.point, kind: 'last', readAt: real.fixAt, where: this.#d.places?.(now) ?? [] };
    else if (real || (this.#held && this.#system && this.#held.position.system !== this.#system)) this.#held = null;
  }

  #look(now: number): void {
    const seq = this.#d.clipboardSeq?.() ?? null;
    const first = !this.#primed;
    this.#primed = true;
    // nothing was copied since the last look: don't even read it
    if (seq !== null && seq === this.#seq && !first) return;
    this.#seq = seq;
    const p = parseShowLocation(this.#d.readClipboard());
    if (!p) return;
    const seen = this.#line;
    if (seq === null && seen && seen.x === p.x && seen.y === p.y && seen.z === p.z) return;
    this.#line = p;
    if (first) return;
    this.take(p, now - POLL_MS / 2);
    this.#d.onRead?.();
  }

  /**
   * A real reading: the position starts again from here. `root`: it was read off the screen (once a second, not
   * logged), this is the system's row of that picture, and on a body `p` carries the game's own longitude. `bare`:
   * there was no planet's row, `p` is the system's row itself, and our turn of the body counts as for a typed one.
   */
  take(p: Vec, at: number, root?: Vec, bare = false): void {
    const display = !!root;
    if (!display) this.#line = p;
    const fresh = startCarry(p, at, this.#systemNow(at));
    const c = this.#carry ? learnFrom(this.#carry, fresh) : fresh;
    if (!display) this.#checkTurn(c, at);
    if (c.bodyId && this.#confirmed.has(c.bodyId)) c.checked = true;
    const turn = c.bodyId ? this.#kept.get(c.bodyId) ?? this.#turn.get(c.bodyId) : undefined;
    if (root && !bare && c.bodyId) {
      // the game's own longitude: nothing of our turn goes on top
      c.checked = true;
      this.#learnTurn(c, root, at);
    } else if (turn !== undefined) {
      c.lon = c.from.lon = wrap180(c.lon + turn);
      c.checked = true;
    }
    const before = this.#carry;
    this.#d.onFix?.({
      x: p.x, y: p.y, z: p.z, at, system: c.system, body: c.bodyId,
      carried: before && !before.ended ? { at: before.at, fixAt: before.fixAt, lat: before.lat, lon: before.lon, height: before.height, point: before.point, body: before.bodyId, error: before.error, course: before.course ?? null } : null,
    });
    if (!display && before && !before.ended && before.bodyId && before.bodyId === c.bodyId && at > before.fixAt) {
      const off = Math.hypot(groundDistance(before, c, bodyById(c.bodyId)!.radius), c.height - before.height);
      this.#d.onReading?.({ off: Math.round(off), said: Math.round(before.error), seconds: Math.round((at - before.fixAt) / 1000), speed: Math.round(before.speed), course: before.course !== undefined });
    }
    const held = this.#held;
    if (held && held.kind !== 'last' && c.bodyId === held.position.bodyId) {
      const off = Math.hypot(groundDistance(held.position, c, bodyById(c.bodyId!)!.radius), c.height - held.position.height);
      this.#d.onEstimate?.({ off: Math.round(off), said: Math.round(held.position.error), kind: held.kind });
    }
    this.#slide = this.#held = null;
    if (before && !before.ended && before.bodyId && before.bodyId === c.bodyId) {
      const off = Math.hypot(groundDistance(before, c, bodyById(c.bodyId)!.radius), c.height - before.height);
      if (off <= SLIDE_MAX_M) this.#slide = { lat: before.lat - c.lat, lon: wrap180(before.lon - c.lon), height: before.height - c.height, at };
    }
    this.#carry = c;
  }

  /** The position for the player's own displays: after a small correction it slides over in `SLIDE_MS`. */
  shown(): LivePosition | null {
    const p = this.position();
    const s = this.#slide;
    if (!p || !s) return p;
    const left = 1 - ((this.#d.now?.() ?? Date.now()) - s.at) / SLIDE_MS;
    if (left <= 0 || left > 1 || p.bodyId !== this.#carry?.bodyId) return p;
    return { ...p, lat: p.lat + s.lat * left, lon: wrap180(p.lon + s.lon * left), height: p.height + s.height * left };
  }

  #systemNow(now: number): string | null {
    return (this.#system = this.#d.system(now) ?? this.#system);
  }

  #site(now: number): Site | null {
    const names = this.#d.places?.(now) ?? [];
    return names.length ? siteNamed(names, this.#systemNow(now)) : null;
  }

  #atSite(now: number): void {
    const site = this.#site(now);
    if (!site) return;
    const c = this.#carry;
    // A name covers a whole city: it never beats a reading that is still good. Good: the ± is smaller than the way to
    // the place's middle, and that is still within a city's reach; in a ship, any reading of the last while.
    if (c && !c.ended && c.site === undefined && c.readAt !== null) {
      const at = c.bodyId ? pointOf(bodyById(c.bodyId)!, c, now) : c.point, to = pointOf(site.body, site, now);
      const away = Math.hypot(at.x - to.x, at.y - to.y, at.z - to.z);
      if (c.error <= away && away <= CITY_M) return;
      // (further than a jump can leave unnoticed, the name is right and the reading is from before it)
      if (away <= JUMPED_M && this.#d.motion(now)?.aboard && now - c.readAt < SITE_AFTER_MS) return;
    }
    const agrees = !!c && !c.ended && c.bodyId === site.body.id && groundDistance(c, site, site.body.radius) <= SITE_M + c.error;
    if (!agrees) this.#carry = siteCarry(site, now, c?.readAt ?? null);
  }

  /**
   * A reading at a named site: its latitude says it is that site, its longitude says whether the body's turn is
   * right. Both differences are told, in degrees, so that a wrong turn and a wrong estimate can be told apart.
   */
  #checkTurn(c: Carry, at: number): void {
    const site = this.#site(at);
    if (!site) return this.#checkUnnamed(c, at);
    if (c.bodyId !== site.body.id) return;
    const north = site.lat - c.lat, degrees = wrap180(site.lon - c.lon);
    const here = Math.abs(rad(north)) * site.body.radius <= SITE_M;
    const seen = this.#turnSeen.get(site.body.id);
    const used = here && !!seen && seen.site !== site.id && Math.abs(wrap180(degrees - seen.degrees)) <= TURN_AGREES_DEG;
    if (used) {
      this.#turn.set(site.body.id, degrees);
      const kept = this.#kept.get(site.body.id);
      if (kept !== null && Math.abs(wrap180(kept - degrees)) > TURN_AGREES_DEG) this.#dropTurn(site.body.id);
    }
    else if (here && !seen) this.#turnSeen.set(site.body.id, { site: site.id, degrees });
    this.#d.onTurn?.(site.body.id, Math.round(north * 100) / 100, Math.round(degrees * 100) / 100, used);
  }

  /**
   * The display prints the same place in the system's frame and in the planet's own: what our sums make of the first,
   * less the second, is what our turn of the body is off by. Two looks that agree settle it, typed readings too.
   */
  #learnTurn(c: Carry, root: Vec, at: number): void {
    const body = bodyById(c.bodyId!);
    if (!body) return;
    const degrees = wrap180(c.lon - spotOn(body, root, at).lon);
    const kept = this.#kept.get(body.id);
    if (kept !== null) {
      if (Math.abs(wrap180(degrees - kept)) <= TURN_READ_DEG) return;
      // it is learned anew from here
      this.#dropTurn(body.id);
    }
    const first = this.#turnShown.get(body.id);
    if (first && at - first.at < TURN_APART_MS) return;
    if (!first || Math.abs(wrap180(degrees - first.degrees)) > TURN_READ_DEG) return void this.#turnShown.set(body.id, { at, degrees });
    this.#turnShown.delete(body.id);
    this.#kept.set(body.id, degrees);
    this.#d.onTurnRead?.(body.id, Math.round(degrees * 100) / 100);
  }

  #dropTurn(body: string): void {
    this.#turnShown.delete(body);
    this.#kept.delete(body);
    this.#d.onTurnDropped?.(body);
  }

  /**
   * The game names no site, but the reading was taken on the ground right at one. Weaker: it can say that a body's turn
   * is right, never turn it.
   */
  #checkUnnamed(c: Carry, at: number): void {
    const motion = this.#d.motion(at);
    const body = c.bodyId ? bodyById(c.bodyId) : null;
    if (!body || !motion || (motion.aboard && !motion.landed) || this.#turn.has(body.id) || this.#kept.get(body.id) !== null) return;
    const site = siteAt(body, c);
    if (!site) return;
    const north = site.lat - c.lat, degrees = wrap180(site.lon - c.lon);
    if (Math.abs(north) < CONFIRMS_DEG && Math.abs(degrees) < CONFIRMS_DEG) this.#confirmed.add(body.id);
    this.#d.onTurn?.(body.id, Math.round(north * 100) / 100, Math.round(degrees * 100) / 100, false, true);
  }

  /** What lies on the clipboard now is not a new reading. */
  ignoreClipboard(): void {
    this.#seq = this.#d.clipboardSeq?.() ?? null;
    const p = parseShowLocation(this.#d.readClipboard());
    if (p && this.#seq === null) this.#line = p;
  }

  /** For the automatic /showlocation: since when the clipboard gate is open, and the carried position. */
  get liveSince(): number | null {
    return this.#liveSince;
  }

  get carried(): Carry | null {
    return this.#carry;
  }

  /** Something has happened that ends the flight as it was: a silence from here on is not flown through. */
  quiet(): void {
    this.#heard = null;
  }

  /** What telemetry says, and through a short silence what it said last. */
  said(now: number): Motion | null {
    const motion = this.#d.motion(now);
    if (motion) {
      this.#heard = { motion, at: now };
      return motion;
    }
    // the altitude of before is not this moment's: the climb goes on, the old reading is left out
    return this.#heard && now - this.#heard.at <= BRIDGE_MS ? { ...this.#heard.motion, altitude: null, above: null } : null;
  }

  position(): LivePosition | null {
    const now = this.#d.now?.() ?? Date.now(), p = livePosition(this.#carry, now);
    // standing where telemetry fell silent, the ship may be as far on as it can have flown since
    const silent = this.#carry && now - this.#carry.at > HEARD_MS ? (now - this.#carry.at) / 1000 : 0;
    return p && silent ? { ...p, error: p.error + this.#carry!.speed * silent } : p;
  }


  /** A jump is over, and this is where it was worked out to end (shared/location/after-jump.ts). */
  estimate({ spot, kind, near }: AfterSpot, now: number): void {
    const body = bodyById(spot.bodyId);
    if (!body || !this.#d.enabled() || this.position()) return;
    const readAt = this.#held?.readAt ?? this.#carry?.fixAt ?? now;
    const at = { lat: spot.lat, lon: spot.lon, height: spot.height };
    this.#held = {
      position: { system: body.system, bodyId: body.id, bodyName: body.name, ...at, estimate: true, error: Math.round(spot.error), fixAt: readAt, near: nearestPlace(body, at) },
      point: pointOf(body, at, now), kind, near, readAt, where: this.#d.places?.(now) ?? [],
    };
  }

  /**
   * A quantum jump is under way: whatever was read before it is over, also where no motion came through to say so
   * (else it would be carried on and sent after the arrival). Not for a reading taken just now, at its end.
   */
  jumping(now: number): void {
    this.quiet();
    const c = this.#carry;
    if (!c || c.ended || now - c.fixAt < JUMP_TAIL_MS) return;
    this.#carry = { ...c, ended: 'quantum' };
    this.#slide = null;
    this.#d.onEnded?.('quantum');
  }

  /** Dead and woken elsewhere, or another server: no position from before says anything, the carried one either. */
  elsewhere(): void {
    this.quiet();
    this.#carry = this.#held = this.#slide = null;
  }

  /** The player has left the body: what was kept of it goes. */
  leftBody(): void {
    this.#held = null;
  }

  /** For the maps only: the real position, and only without one the last place the player could be. */
  onMap(): OnMap | null {
    const real = this.position();
    return real ? { position: real, point: this.#carry!.point, carry: this.#carry! } : this.#held;
  }
}
