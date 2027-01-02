/**
 * The position read off the game's own text, when it is on the screen: found by itself, then once a second, checked,
 * and handed on like a typed one. While there is no text it is looked for rarely. No Electron import.
 */
import type { Hud, Known } from '../../../shared/location/hud-read';
import { HudCheck } from '../../../shared/location/hud-check';
import { viewOf, type View } from '../../../shared/location/hud-view';
import type { Vec } from '../../../shared/location/geo';

export const HUD_EVERY_MS = 1000;
/** A timer fires a few ms early or late: a look due within this is due now, not half a second later. */
const EARLY_MS = 100;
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
/**
 * After a look that gave no position (bright ground behind the text, a menu over it) the next one is a second later
 * for this long, then less often for a while, before the rare looks. Between two searches of the whole corner the
 * known rows alone are read (processor).
 */
export const HUD_AGAIN_FOR_MS = 60_000;
export const HUD_SLOWER_MS = 3000;
/** The first few looks after a miss come this soon: the ground behind the text has moved on by then. */
export const HUD_SOON_MS = 500;
const SOON_LOOKS = 6;
export const HUD_SLOWER_FOR_MS = 3 * 60_000;
/** The game's settings file switches the text on and it was not read yet (a bright sky behind it, say): looked for this often. */
export const HUD_NAMED_MS = 5000;
const SEARCH_EVERY = 5;
/** Flying, with a reading earlier in this session: looked for every HUD_SLOWER_MS this long, then every LOOK_AGAIN_MS. */
export const HUD_FLYING_FOR_MS = 20 * 60_000;
/** Back in the game after being elsewhere: this long to read again before anything is typed. */
const BACK_MS = 3000;
/** The camera's direction is worth this long. */
const VIEW_MS = 4000;

/** Two pictures closer in time than this are one and the same (the body cam's, read twice). */
const SAME_PICTURE_MS = 200;

/**
 * What one look gave; `'away'`: the game's window can not be seen; `'covered'`: another window lies over its corner;
 * null: nothing could be looked at. `at`: when the picture was taken. `text`: rows of the game's text were there.
 */
export type HudSeen = (Pick<Hud, 'root' | 'zones' | 'camDir' | 'cells' | 'loose'> & { sure?: boolean; text?: boolean; at?: number }) | 'away' | 'covered' | 'unreadable' | null;

export type HudDeps = {
  /** The player's switch, the game running and telemetry live. */
  wanted(): boolean;
  /** The player is in the game (not loading, not in the menu). */
  inGame(now: number): boolean;
  /** The game's own settings file switches the text on. */
  named(): boolean;
  read(known: Known | null, camera?: boolean): Promise<HudSeen>;
  release(): void;
  motion(now: number): { speed: number | null; quantum: boolean; altitude?: number | null; climb?: number | null; aboard?: boolean } | null;
  system(now: number): string | null;
  /** `root`: the system's row of the same picture. */
  take(p: Vec, at: number, root: Vec, bare: boolean): void;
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
  /** Looks since `from`: how many were taken, brought the same point while flying, and why the others gave none. */
  #tally: { from: number; looks: number; reads: number; same: number; lost: Map<string, number> } | null = null;
  #unreadable = 0;
  #unreadableAt = -Infinity;
  #everRead = false;
  #viewAt = 0;
  /** The camera's direction as last read, and the quick look for it that is under way. */
  #camera: { camDir: [number, number, number]; at: number } | null = null;
  #quick: Promise<void> | null = null;
  /** When the last picture looked at was taken. */
  #pictureAt = -Infinity;
  /** Since when the text is read with no position to take from it. */
  #noRowSince: number | null = null;
  /** Looks without a position since the last with one, and when that was; null: none since the search began. */
  #misses = 0;
  #textAt: number | null = null;
  #searchSince: number | null = null;
  #nextAt = 0;
  #named = false;
  #leftWhileReading = false;
  #busy = false;
  #working = false;
  /** When the text was last read, kept over a stop: telemetry drops out for a while now and then. */
  #lastReadAt = -Infinity;
  /** The highest speed telemetry gave since the last reading taken, m/s. */
  #fastest = 0;
  /** Sitting in a ship, as telemetry last said. */
  #aboard: boolean | null = null;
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

  /** The camera's direction as the game wrote it, moments ago; null when that is not being read. */
  get camera(): [number, number, number] | null {
    return this.#camera && this.#now() - this.#camera.at < VIEW_MS ? this.#camera.camDir : null;
  }

  /** Between the full looks, for a compass in open space: the camera's row alone. Never holds one of them up. */
  async lookCamera(): Promise<void> {
    const known = this.#known, now = this.#now();
    if (this.#busy || !known || this.#textAt === null || this.#misses || now >= this.#nextAt - EARLY_MS || !this.#d.wanted()) return;
    this.#busy = true;
    const round = this.#round;
    this.#quick = (async () => {
      try {
        const seen = await this.#d.read(known, true);
        if (round === this.#round && typeof seen === 'object' && seen?.camDir) this.#camera = { camDir: seen.camDir, at: seen.at ?? now };
      } catch {
        // the full look says what is wrong
      } finally {
        this.#busy = false;
        this.#quick = null;
      }
    })();
    return this.#quick;
  }

  async tick(): Promise<void> {
    // a quick look is short: the full one waits for it rather than lose its turn
    if (this.#quick) await this.#quick;
    if (!this.#d.wanted()) return this.stop();
    if (this.#unreadable >= UNREADABLE_LOOKS) return;
    const now = this.#now();
    this.#say();
    this.#tell(now);
    const motion = this.#d.motion(now);
    // a jump ends what the readings before it can vouch for, also one no look fell into
    if (motion?.quantum) this.#check.forget();
    else this.#fastest = Math.max(this.#fastest, motion?.speed ?? 0);
    // sat down or got up: another view, and the text may read again; looked for now, not when the next look is due
    if (motion?.aboard !== undefined) {
      if (this.#aboard !== null && motion.aboard !== this.#aboard) this.#nextAt = 0;
      this.#aboard = motion.aboard;
    }
    if (this.#busy) return;
    // the text on the screen is proof enough: telemetry says nothing of the player for a while when nothing changes
    if (!this.#d.inGame(now) && this.#textAt === null) {
      // a loading screen or the menu: the search starts again afterwards, at once
      if (!this.working) (this.#searchSince = this.#textAt = null), (this.#nextAt = 0);
      return;
    }
    const named = this.#d.named();
    if (named && !this.#named) (this.#searchSince = null), (this.#nextAt = 0);
    this.#named = named;
    if (now < this.#nextAt - EARLY_MS) return;
    this.#busy = true;
    const round = this.#round;
    try {
      // after a miss the known rows alone; every few looks they are searched for again (without `tops`: one row may
      // still read while another that is needed has moved or was never made out)
      const search = this.#misses % SEARCH_EVERY === SEARCH_EVERY - 1;
      const limited = this.#known && this.#textAt !== null && this.#misses ? (search ? { ...this.#known, tops: undefined } : { ...this.#known, only: true }) : this.#known;
      const seen = await this.#d.read(limited);
      if (round !== this.#round) return;
      if (seen === 'away' || seen === 'covered') {
        if (this.#everRead) this.#count(now, seen === 'away' ? 'not in front' : 'covered');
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
        if (this.#everRead) this.#count(now, 'unreadable background');
        return this.#missed(now);
      }
      if (seen) this.#unreadable = 0;
      if (seen?.camDir) this.#camera = { camDir: seen.camDir, at: seen.at ?? now };
      // a row that did not come out whole can still be completed from the reading before
      if (seen?.root || (seen?.loose?.root && this.#textAt !== null)) (this.#everRead = true), this.#found(seen, now);
      else {
        if (this.#everRead) this.#count(now, seen?.text ? 'row missing' : 'no text');
        this.#missed(now);
      }
    } catch (err) {
      if (round !== this.#round) return;
      this.#d.log(`reading the display: ${(err as Error).message}`);
      this.#nextAt = now + LOOK_LATE_MS;
    } finally {
      this.#busy = false;
    }
  }

  /** One look for the log: `why` it gave no position, or null. */
  #count(now: number, why: string | null): void {
    const t = (this.#tally ??= { from: now, looks: 0, reads: 0, same: 0, lost: new Map() });
    t.looks++;
    if (why) t.lost.set(why, (t.lost.get(why) ?? 0) + 1);
    else t.reads++;
  }

  #found(seen: Exclude<HudSeen, 'away' | 'covered' | 'unreadable' | null>, now: number): void {
    this.#lastReadAt = now;
    // whatever this look was limited to, the next decides for itself
    this.#known = seen.cells && { ...seen.cells, only: false };
    this.#textAt = now;
    this.#nextAt = now + HUD_EVERY_MS;
    const motion = this.#d.motion(now);
    // in a jump the line may stand still: nothing is taken, and the next reading starts a new pair
    if (motion?.quantum) return this.#count(now, 'jump'), this.#check.forget();
    const at = seen.at ?? now;
    // the same picture again, or an older one, proves nothing
    if (at - this.#pictureAt < SAME_PICTURE_MS) return;
    this.#pictureAt = at;
    const taken = this.#check.accept(seen, at, motion?.speed ?? null, this.#d.system(now),
      { altitude: motion?.altitude ?? null, climb: motion?.climb ?? null, fastest: this.#fastest });
    if (!taken) {
      const why = this.#check.why;
      this.#count(now, why === 'one row' || why === 'no row' ? 'row missing' : why === 'first' ? 'waiting for a second' : why === 'too far' ? 'too far from the last' : why);
      // the row is there and could not be read or used: the same as a miss, looked at again soon
      if (why !== 'first' && ++this.#misses <= SOON_LOOKS) this.#nextAt = now + HUD_SOON_MS;
      return;
    }
    this.#count(now, null);
    this.#fastest = motion?.speed ?? 0;
    this.#misses = 0;
    this.#view = seen.camDir ? viewOf(seen.camDir, taken.at) : null;
    this.#viewAt = at;
    // on the ground, or with no row for that where the system's own has it (a station stands still there)
    const where = (taken.bare ? taken.at?.fromCentre : taken.at?.local) ?? taken.p, before = this.#stoodAt;
    this.#stoodAt = where;
    if ((motion?.speed ?? 0) > FLYING_M && before && before.x === where.x && before.y === where.y && before.z === where.z) this.#tally!.same++;
    const speed = motion?.speed ?? (before ? Math.hypot(where.x - before.x, where.y - before.y, where.z - before.z) : Infinity);
    if (speed < STILL_M) this.#nextAt = now + HUD_STANDING_MS;
    // near a body with no row of its own: it may only have been covered when the rows were last searched
    if (taken.bare && taken.at) {
      this.#noRowSince ??= now;
      if (now - this.#noRowSince >= LOOK_MS) this.#known = this.#noRowSince = null;
    } else this.#noRowSince = null;
    this.#d.take(taken.p, at, taken.root, taken.bare);
    this.#readAt = at;
  }

  #missed(now: number): void {
    this.#misses++;
    const since = this.#textAt === null ? Infinity : now - this.#textAt;
    if (since < HUD_AGAIN_FOR_MS) return void (this.#nextAt = now + (this.#misses <= SOON_LOOKS ? HUD_SOON_MS : HUD_EVERY_MS));
    // a ship under way with the text switched on: lost in a fight, say, it is looked for closely for much longer
    const flying = this.#everRead && (this.#d.motion(now)?.speed ?? 0) > FLYING_M;
    if (since < (flying ? HUD_FLYING_FOR_MS : HUD_SLOWER_FOR_MS)) return void (this.#nextAt = now + HUD_SLOWER_MS);
    this.#known = this.#textAt = null;
    this.#searchSince ??= now;
    const searching = now - this.#searchSince;
    if (this.#named && !this.#everRead && searching < LOOK_EARLY_FOR_MS) return void (this.#nextAt = now + HUD_NAMED_MS);
    this.#nextAt = now + (this.#everRead ? (flying || searching < LOOK_AGAIN_FOR_MS ? LOOK_AGAIN_MS : LOOK_MS) : searching < LOOK_EARLY_FOR_MS ? LOOK_MS : LOOK_LATE_MS);
  }

  /** Counts only: no place, name or id goes into the log. */
  #tell(now: number): void {
    const t = this.#tally;
    if (!t || now - t.from < TELL_MS) return;
    this.#tally = null;
    const lost = [...t.lost].map(([why, n]) => `, ${why}: ${n}`).join('');
    this.#d.log(`display in the last minute: ${t.looks} looks, ${t.reads} taken, the same point while flying: ${t.same}${lost}`);
  }

  #say(): void {
    if (this.working === this.#working) return;
    this.#working = this.working;
    this.#d.log(this.#working ? 'the position is read from the display' : 'the display can not be read: typing takes over');
  }

  stop(): void {
    if (this.#readAt === null && !this.#known && !this.#nextAt && !this.#busy) return;
    this.#round++;
    this.#readAt = this.#known = this.#view = this.#camera = this.#textAt = this.#searchSince = this.#stoodAt = null;
    this.#nextAt = this.#misses = 0;
    this.#pictureAt = this.#unreadableAt = -Infinity;
    this.#unreadable = 0;
    // read moments ago: the text is most likely still switched on, and is looked for again soon
    this.#everRead &&= this.#now() - this.#lastReadAt < LOOK_AGAIN_FOR_MS;
    this.#noRowSince = this.#tally = null;
    this.#fastest = 0;
    this.#aboard = null;
    this.#named = this.#working = this.#leftWhileReading = false;
    this.#check.forget();
    this.#d.release();
  }
}
