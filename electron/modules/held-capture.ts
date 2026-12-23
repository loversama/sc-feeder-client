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

/** Waits after the 1st, 2nd and 3rd failed open in a row; after one more nothing is tried until `reset`. */
export const OPEN_RETRY_MS = [30_000, 120_000, 600_000];
/** Opens per app run: whatever makes the stream end again and again, its cost stays below about a gigabyte. */
export const MAX_OPENS = 50;

export const CANNOT_CAPTURE = 'The body cam cannot capture the game window, so nothing is shared. Switch it off and on to try again.';
export const TOO_MANY_OPENS = 'The body cam had to restart its capture too often, so nothing is shared. Restart VOIDLOG to use it again.';

export type HeldCaptureDeps = {
  open: (sourceId: string) => Promise<void>;
  /** Ends the stream; also called to clear up after an open that is no longer wanted. */
  close: () => void;
  /** An open is being tried: how many since the app started (for the log). */
  opening?: (count: number) => void;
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

  constructor(deps: HeldCaptureDeps) {
    this.#d = deps;
  }

  /** The window that is being captured right now. */
  get sourceId(): string | null {
    return this.#id;
  }

  /** Why nothing will be tried any more, as a sentence for the player; null = it may try. */
  get blocked(): string | null {
    if (this.#id !== null) return null;
    if (this.#opens >= MAX_OPENS) return TOO_MANY_OPENS;
    return this.#fails > OPEN_RETRY_MS.length ? CANNOT_CAPTURE : null;
  }

  /** The stream of this window is open afterwards, or this throws. */
  async ensure(sourceId: string): Promise<void> {
    while (this.#opening) {
      const o = this.#opening;
      if (o.id === sourceId) return o.done;
      await o.done.catch(() => {});
    }
    if (this.#id === sourceId) return;
    const now = (this.#d.now ?? Date.now)();
    if (this.#fails > OPEN_RETRY_MS.length) throw new Error(CANNOT_CAPTURE);
    if (now < this.#notBefore) throw new Error('the game window could not be captured; trying again shortly');
    this.release();
    if (this.#opens >= MAX_OPENS) throw new Error(TOO_MANY_OPENS);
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
        if (generation === this.#generation) this.#failed();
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

  #failed(): void {
    this.#notBefore = (this.#d.now ?? Date.now)() + (OPEN_RETRY_MS[this.#fails] ?? 0);
    this.#fails++;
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
    this.#failed();
  }

  /** Stop capturing (sharing off, game closed, stream ended). */
  release(): void {
    this.#generation++;
    // also while it is still opening: the capture ends at once
    if (this.#id === null && !this.#opening) return;
    this.#id = null;
    this.#d.close();
  }

  /** The player switched the body cam on again: stop and forget earlier failures. */
  reset(): void {
    this.release();
    this.#fails = 0;
    this.#notBefore = 0;
  }
}
