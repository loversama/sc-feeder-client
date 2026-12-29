/**
 * The position read off the game's own text, when it is on the screen: found by itself, then once a second, checked,
 * and handed on like a typed one. While there is no text it is looked for rarely. No Electron import.
 */
import type { Hud, Known } from '../../../shared/location/hud-read';
import { HudCheck } from '../../../shared/location/hud-check';
import { viewOf, type View } from '../../../shared/location/hud-view';
import type { Vec } from '../../../shared/location/geo';

export const HUD_EVERY_MS = 1000;
/** How often the log says how the readings went, and above which speed (m/s) the same point twice is odd. */
const TELL_MS = 60_000;
const FLYING_M = 20;
/** While standing still this is enough. */
export const HUD_STANDING_MS = 3000;
/** Slower than this is standing, m/s; on foot, where no speed is said, moving less than this between two readings. */
const STILL_M = 1;
/**
 * This many looks, this far apart, showing nothing but one colour while nothing was ever read: the screen can not be
 * read here, until the game starts again. After a reading, a black screen is the game's own (a death, a fade).
 */
const UNREADABLE_LOOKS = 3;
export const UNREADABLE_APART_MS = 10_000;
/** This long without a reading that holds, and /showlocation is typed again. */
export const HUD_LOST_MS = 5000;
/** A look this often for the first minutes in the game, then less often. */
export const LOOK_MS = 60_000;
export const LOOK_LATE_MS = 5 * 60_000;
export const LOOK_EARLY_FOR_MS = 5 * 60_000;
/** Once read in this game session, the text is most likely still switched on: looked for this often, for this long. */
export const LOOK_AGAIN_MS = 10_000;
export const LOOK_AGAIN_FOR_MS = 10 * 60_000;
/** After the text goes away (a menu over it, mostly) it is looked for a few times soon, before the rare looks. */
const AFTER_LOSS_MS = [1000, 1000, 1000, 1000, 1000, 10_000, 10_000, 10_000];
/** Back in the game after being elsewhere: this long to read again before anything is typed. */
const BACK_MS = 3000;
/** The camera's direction is worth this long. */
const VIEW_MS = 4000;

/** Two pictures closer in time than this are one and the same (the body cam's, read twice). */
const SAME_PICTURE_MS = 200;

/** What one look gave; `'away'`: the game is not in front; null: nothing could be looked at. `at`: when the picture was taken. */
export type HudSeen = (Pick<Hud, 'root' | 'zones' | 'camDir' | 'cells'> & { at?: number }) | 'away' | 'unreadable' | null;

export type HudDeps = {
  /** The player's switch, the game running and telemetry live. */
  wanted(): boolean;
  /** The player is in the game (not loading, not in the menu). */
  inGame(now: number): boolean;
  /** The game's own settings file switches the text on. */
  named(): boolean;
  read(known: Known | null): Promise<HudSeen>;
  release(): void;
  motion(now: number): { speed: number | null; quantum: boolean } | null;
  system(now: number): string | null;
  /** `root`: the system's row of the same picture. */
  take(p: Vec, at: number, root: Vec): void;
  log(line: string): void;
  now?(): number;
};

export class HudWatch {
  #d: HudDeps;
  #check = new HudCheck();
  #known: Known | null = null;
  #readAt: number | null = null;
  #view: View | null = null;
  #stoodAt: Vec | null = null;
  /** Readings since `from`, and how many of them brought exactly the same point while flying. */
  #tally: { from: number; reads: number; same: number } | null = null;
  #unreadable = 0;
  #unreadableAt = -Infinity;
  #everRead = false;
  #viewAt = 0;
  /** When the last picture looked at was taken. */
  #pictureAt = -Infinity;
  /** Since when the text is read with no position to take from it. */
  #noRowSince: number | null = null;
  /** Misses since the text was last there; null: not seen since the search began. */
  #misses: number | null = null;
  #searchSince: number | null = null;
  #nextAt = 0;
  #named = false;
  #leftWhileReading = false;
  #busy = false;
  #working = false;
  /** Raised by stop(): a look still under way counts for nothing. */
  #round = 0;

  constructor(deps: HudDeps) {
    this.#d = deps;
  }

  #now(): number {
    return this.#d.now?.() ?? Date.now();
  }

  /** A position came off the screen moments ago: nothing needs to be typed. */
  get working(): boolean {
    return this.#readAt !== null && this.#now() - this.#readAt < HUD_LOST_MS;
  }

  /** Where the camera looks, moments ago; null when that is not being read. */
  get view(): View | null {
    return this.#view && this.#now() - this.#viewAt < VIEW_MS ? this.#view : null;
  }

  async tick(): Promise<void> {
    if (!this.#d.wanted()) return this.stop();
    if (this.#unreadable >= UNREADABLE_LOOKS) return;
    const now = this.#now();
    this.#say();
    this.#tell(now);
    if (this.#busy) return;
    if (!this.#d.inGame(now)) {
      // a loading screen or the menu: the search starts again afterwards, at once
      if (!this.working) (this.#searchSince = this.#misses = null), (this.#nextAt = 0);
      return;
    }
    const named = this.#d.named();
    if (named && !this.#named) (this.#searchSince = null), (this.#nextAt = 0);
    this.#named = named;
    if (now < this.#nextAt) return;
    this.#busy = true;
    const round = this.#round;
    try {
      const seen = await this.#d.read(this.#known);
      if (round !== this.#round) return;
      if (seen === 'away') {
        this.#leftWhileReading ||= this.working;
        this.#nextAt = now + HUD_EVERY_MS;
        return;
      }
      if (this.#leftWhileReading) {
        this.#leftWhileReading = false;
        this.#readAt = now - (HUD_LOST_MS - BACK_MS);
      }
      if (seen === 'unreadable') {
        if (!this.#everRead && now - this.#unreadableAt >= UNREADABLE_APART_MS) {
          this.#unreadableAt = now;
          if (++this.#unreadable === UNREADABLE_LOOKS) this.#d.log('display: unreadable');
        }
        return this.#missed(now);
      }
      if (seen) this.#unreadable = 0;
      if (seen?.root) (this.#everRead = true), this.#found(seen, now);
      else this.#missed(now);
    } catch (err) {
      if (round !== this.#round) return;
      this.#d.log(`reading the display: ${(err as Error).message}`);
      this.#nextAt = now + LOOK_LATE_MS;
    } finally {
      this.#busy = false;
    }
  }

  #found(seen: Exclude<HudSeen, 'away' | 'unreadable' | null>, now: number): void {
    this.#known = seen.cells;
    this.#misses = 0;
    this.#nextAt = now + HUD_EVERY_MS;
    const motion = this.#d.motion(now);
    // in a jump the line may stand still: nothing is taken, and the next reading starts a new pair
    if (motion?.quantum) return this.#check.forget();
    const at = seen.at ?? now;
    // the same picture again, or an older one, proves nothing
    if (at - this.#pictureAt < SAME_PICTURE_MS) return;
    this.#pictureAt = at;
    const taken = this.#check.accept(seen, at, motion?.speed ?? null, this.#d.system(now));
    if (!taken) return;
    this.#view = seen.camDir ? viewOf(seen.camDir, taken.at) : null;
    this.#viewAt = at;
    // on the ground, or with no row for that where the system's own has it (a station stands still there)
    const where = (taken.p ? taken.at?.local : taken.at?.fromCentre) ?? taken.p!, before = this.#stoodAt;
    this.#stoodAt = where;
    if (taken.p) {
      this.#tally ??= { from: now, reads: 0, same: 0 };
      this.#tally.reads++;
      if ((motion?.speed ?? 0) > FLYING_M && before && before.x === where.x && before.y === where.y && before.z === where.z) this.#tally.same++;
    }
    const speed = motion?.speed ?? (before ? Math.hypot(where.x - before.x, where.y - before.y, where.z - before.z) : Infinity);
    if (speed < STILL_M) this.#nextAt = now + HUD_STANDING_MS;
    if (!taken.p) {
      // the planet's row may only have been covered when the rows were last searched: searched again, rarely
      this.#noRowSince ??= now;
      if (now - this.#noRowSince >= LOOK_MS) this.#known = this.#noRowSince = null;
      return;
    }
    this.#noRowSince = null;
    this.#d.take(taken.p, at, seen.root!);
    this.#readAt = at;
  }

  #missed(now: number): void {
    if (this.#misses !== null && this.#misses < AFTER_LOSS_MS.length) {
      this.#nextAt = now + AFTER_LOSS_MS[this.#misses++];
      if (this.#misses === AFTER_LOSS_MS.length) this.#searchSince = now;
      return;
    }
    this.#known = null;
    this.#searchSince ??= now;
    const since = now - this.#searchSince;
    this.#nextAt = now + (this.#everRead ? (since < LOOK_AGAIN_FOR_MS ? LOOK_AGAIN_MS : LOOK_MS) : since < LOOK_EARLY_FOR_MS ? LOOK_MS : LOOK_LATE_MS);
  }

  /** Counts only: no place goes into the log. */
  #tell(now: number): void {
    const t = this.#tally;
    if (!t || now - t.from < TELL_MS) return;
    this.#tally = null;
    this.#d.log(`display readings in the last minute: ${t.reads}, the same point while flying: ${t.same}`);
  }

  #say(): void {
    if (this.working === this.#working) return;
    this.#working = this.working;
    this.#d.log(this.#working ? 'the position is read from the display' : 'the display can not be read: typing takes over');
  }

  stop(): void {
    if (this.#readAt === null && !this.#known && !this.#nextAt && !this.#busy) return;
    this.#round++;
    this.#readAt = this.#known = this.#view = this.#misses = this.#searchSince = this.#stoodAt = null;
    this.#nextAt = 0;
    this.#pictureAt = this.#unreadableAt = -Infinity;
    this.#unreadable = 0;
    this.#everRead = false;
    this.#noRowSince = this.#tally = null;
    this.#named = this.#working = this.#leftWhileReading = false;
    this.#check.forget();
    this.#d.release();
  }
}
