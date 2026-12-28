/**
 * One capture stream of the game window, kept open and reused.
 *
 * Windows: every capture session Electron opens leaves a buffer of the window's size in the main process's graphics
 * memory until the app quits (electron/electron#55180), also each thumbnail of a window list. So the body cam never
 * opens one per picture: the pictures, the live view too, come from this one stream. It is replaced only when the
 * game window is another one, and a failed open is not repeated at frame or picture rate (it may cost memory as well).
 *
 * Electron-free; wiring: bodycam-manager.ts.
 */

/** Waits after the 1st, 2nd, 3rd and every further failed open in a row. It never stops for good. */
export const OPEN_RETRY_MS = [30_000, 120_000, 600_000, 30 * 60_000];
/** Opens at will per app run; after these, one an hour: whatever ends the stream again and again, its cost stays bounded. */
export const MAX_OPENS = 50;
export const SPENT_EVERY_MS = 60 * 60_000;

const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60_000));
export const cannotCapture = (ms: number) => `The body cam cannot capture the game window right now, so nothing is shared. It tries again in ${minutes(ms)} min.`;
export const tooManyOpens = (ms: number) => `The body cam had to restart its capture often, so nothing is shared. Next try in ${minutes(ms)} min; restarting VOIDLOG also helps.`;

export type HeldCaptureDeps = {
  open: (sourceId: string) => Promise<void>;
  /** Ends the stream; also called to clear up after an open that is no longer wanted. */
  close: () => void;
  /** An open is being tried: how many since the app started (for the log). */
  opening?: (count: number) => void;
  /** An open failed: why, and in how long the next one may be. */
  failed?: (why: string, waitMs: number) => void;
  now?: () => number;
};

export class HeldCapture {
  #d: HeldCaptureDeps;
  #id: string | null = null;
  #opening: { id: string; done: Promise<void> } | null = null;
  #generation = 0;
  #fails = 0;
  #notBefore = 0;
  #opens = 0;
  #openedAt = 0;
  /** The window of the last try: another one is a fresh start. */
  #window: string | null = null;

  constructor(deps: HeldCaptureDeps) {
    this.#d = deps;
  }

  /** The window that is being captured right now. */
  get sourceId(): string | null {
    return this.#id;
  }

  #now(): number {
    return (this.#d.now ?? Date.now)();
  }

  /** How long the next open has to wait because so many were made already. */
  #spentFor(): number {
    return this.#opens < MAX_OPENS ? 0 : Math.max(0, this.#openedAt + SPENT_EVERY_MS - this.#now());
  }

  /**
   * Why nothing is tried just now, as a sentence for the player; null = it may try. Only the long waits: while this is
   * a sentence nothing calls `ensure`.
   */
  get blocked(): string | null {
    if (this.#id !== null) return null;
    const spent = this.#spentFor();
    if (spent) return tooManyOpens(Math.max(spent, this.#notBefore - this.#now()));
    const wait = this.#notBefore - this.#now();
    return this.#fails >= OPEN_RETRY_MS.length && wait > 0 ? cannotCapture(wait) : null;
  }

  /** The stream of this window is open afterwards, or this throws. */
  async ensure(sourceId: string): Promise<void> {
    while (this.#opening) {
      const o = this.#opening;
      if (o.id === sourceId) return o.done;
      await o.done.catch(() => {});
    }
    if (this.#id === sourceId) return;
    // what stands behind "|" is the frame rate, not another window
    const window = sourceId.split('|')[0];
    if (window !== this.#window) this.forget();
    this.#window = window;
    const now = this.#now(), spent = this.#spentFor();
    if (now < this.#notBefore) throw new Error('the game window could not be captured; trying again shortly');
    if (spent) {
      // a working stream of this window at another rate is better than none for an hour
      if (this.#id?.split('|')[0] === window) return;
      this.release();
      throw new Error(tooManyOpens(spent));
    }
    this.release();
    this.#openedAt = now;
    this.#opens++; // not inside the optional call: without a listener its argument is not evaluated
    this.#d.opening?.(this.#opens);
    const generation = this.#generation;
    const done = this.#d.open(sourceId).then(
      () => {
        // released while it was opening: it must not stay
        if (generation !== this.#generation) {
          this.#d.close();
          throw new Error('capture no longer wanted');
        }
        this.#id = sourceId;
      },
      (err) => {
        // stopped by us while it was opening: not a failure
        if (generation === this.#generation) this.#failed((err as Error).message);
        throw err;
      },
    );
    this.#opening = { id: sourceId, done };
    try {
      await done;
    } finally {
      this.#opening = null;
    }
  }

  #failed(why: string): void {
    const wait = OPEN_RETRY_MS[Math.min(this.#fails, OPEN_RETRY_MS.length - 1)];
    this.#notBefore = this.#now() + wait;
    this.#fails++;
    this.#d.failed?.(why, Math.max(wait, this.#spentFor()));
  }

  /** The stream gave a picture: earlier failures are over. (Opening alone does not say that it works.) */
  worked(): void {
    this.#fails = 0;
    this.#notBefore = 0;
  }

  /** The stream ended or stopped answering: let it go, and count it like a failed open. */
  drop(): void {
    if (this.#id === null) return;
    this.release();
    this.#failed('the stream ended or stopped answering');
  }

  /** Stop capturing (sharing off, game closed, stream ended). */
  release(): void {
    this.#generation++;
    // also while it is still opening: the capture ends at once
    if (this.#id === null && !this.#opening) return;
    this.#id = null;
    this.#d.close();
  }

  /** A fresh start (another game window, the game closed): earlier failures are over, the count of opens is not. */
  forget(): void {
    this.#fails = 0;
    this.#notBefore = 0;
  }

  /** The player switched the body cam on again: stop and forget earlier failures. */
  reset(): void {
    this.release();
    this.forget();
  }
}
