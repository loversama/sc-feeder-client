/**
 * How the Game.log is read while the game writes it. Pure.
 *
 * The game can write without a pause for seconds, so a read can't wait for quiet: it happens as soon as the file
 * changes, at most once per READ_EVERY_MS (each read is also one piece sent to the server), and takes only whole
 * lines. The rest of a half-written line is read next time.
 */
export const READ_EVERY_MS = 1000;

/** The bytes up to and including the last line end; empty when no line is complete. */
export const wholeLines = <T extends Uint8Array>(bytes: T): T => bytes.subarray(0, bytes.lastIndexOf(10) + 1) as T;

/**
 * Calls `run` for every `poke`, but not more often than `everyMs`; pokes while waiting become one call. One more
 * call follows the last poke: chokidar drops a change that comes right after another, so a burst's last lines may
 * have no event of their own.
 */
export function paced(run: () => void, everyMs = READ_EVERY_MS): { poke: () => void; stop: () => void } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let last = -Infinity;
  let poked = false;
  const next = () => {
    timer ??= setTimeout(() => {
      timer = null;
      last = performance.now();
      const again = poked;
      poked = false;
      run();
      if (again) next();
    }, Math.max(0, last + everyMs - performance.now()));
  };
  return {
    poke() {
      poked = true;
      next();
    },
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      poked = false;
    },
  };
}
