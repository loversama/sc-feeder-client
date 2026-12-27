/**
 * Once a second: the corner of the game's picture, the position read off it, checked, and handed on like a typed one.
 * The picture is read and dropped: never stored, never sent. No Electron import.
 */
import { readHud, type Known, type Picture } from '../../../shared/location/hud-read';
import { HudCheck } from '../../../shared/location/hud-check';
import type { Vec } from '../../../shared/location/geo';

export const HUD_EVERY_MS = 1000;
/** This long without a reading that holds, and /showlocation is typed again. */
export const HUD_LOST_MS = 5000;
/** While nothing reads (the text is not switched on in the game), it is looked for less and less often. */
const RETRY_MS = [1000, 1000, 1000, 1000, 1000, 1000, 5000, 10_000, 20_000, 30_000];
/** This many misses in a row: the size of the text may have changed (window, resolution), so it is measured anew. */
const FORGET_AFTER = 5;

export type HudDeps = {
  /** The player's switch, the game running and telemetry live. */
  wanted(): boolean;
  /** The top right corner of the game's window now; null when there is none. */
  grab(): Promise<Picture | null>;
  release(): void;
  motion(now: number): { speed: number | null; quantum: boolean } | null;
  system(now: number): string | null;
  take(p: Vec, at: number): void;
  log(line: string): void;
  now?(): number;
};

export class HudWatch {
  #d: HudDeps;
  #known: Known | null = null;
  #check = new HudCheck();
  #readAt: number | null = null;
  #misses = 0;
  #nextAt = 0;
  #busy = false;
  #working = false;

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

  async tick(): Promise<void> {
    if (!this.#d.wanted()) return this.stop();
    const now = this.#now();
    this.#say();
    if (this.#busy || now < this.#nextAt) return;
    this.#busy = true;
    try {
      const picture = await this.#d.grab();
      const hud = picture && readHud(picture, this.#known);
      const motion = this.#d.motion(now);
      if (hud?.root) {
        this.#known = hud.cells;
        this.#misses = 0;
        // in a jump the line may stand still: nothing is taken, and the next reading starts a new pair
        const p = motion?.quantum ? null : this.#check.accept(hud, now, motion?.speed ?? null, this.#d.system(now));
        if (motion?.quantum) this.#check.forget();
        if (p) {
          this.#d.take(p, now);
          this.#readAt = now;
        }
        this.#nextAt = now + HUD_EVERY_MS;
      } else {
        this.#nextAt = now + RETRY_MS[Math.min(this.#misses++, RETRY_MS.length - 1)];
        if (this.#misses >= FORGET_AFTER) this.#known = null;
      }
    } catch (err) {
      this.#d.log(`reading the display: ${(err as Error).message}`);
      this.#nextAt = now + RETRY_MS[RETRY_MS.length - 1];
    } finally {
      this.#busy = false;
    }
  }

  #say(): void {
    if (this.working === this.#working) return;
    this.#working = this.working;
    this.#d.log(this.#working ? 'the position is read from the display' : 'the display can not be read: typing takes over');
  }

  stop(): void {
    if (this.#readAt === null && !this.#known && !this.#misses) return;
    this.#readAt = this.#known = null;
    this.#misses = this.#nextAt = 0;
    this.#working = false;
    this.#check.forget();
    this.#d.release();
  }
}
