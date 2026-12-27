/** The landing display's arithmetic (pure). Heights are metres under the gear, `sink` is metres a second downwards. */

export type Tone = 'calm' | 'warn' | 'bad' | 'ok';
/** Slower than this counts as hovering: no touchdown is foretold. */
export const HOVER = 0.3;
/** The game sent nothing for so long: the last height is not the height any more, so nothing is foretold from it. */
export const QUIET_MS = 2000;
/** The app sends the page something at least every 2 s, also in a silence. This much later it is stuck itself. */
const APP_LATE_MS = 3000;
/**
 * How long the game has been silent, ms. `at` is when the app put the update together and `heard` the game's last frame
 * then, both by the app's clock: a slow PC that shows an update late does not make the game silent.
 */
export const silentFor = (at: number, heard: number, now: number): number => (heard ? Math.max(0, at - heard, now - at - APP_LATE_MS) : 0);

/**
 * TO BE TUNED with more landings: how quick is quick, all in one place. Not numbers from the game: set against 24 recorded landings of eight ships, which
 * touched down at up to 13 m/s without a scratch. None of them would have been red, a quarter yellow for a moment.
 */
const QUICK = { base: 10, perMetre: 0.2, below: 150 };
const TOO_FAST = { times: 1.5, below: 50 };
/** A colour shows once it has held this long: one hasty reading is no alarm. */
export const HOLD_MS = 500;
/** What an ordinary landing sinks at most at this height, m/s. */
export const easySink = (h: number): number => QUICK.base + h * QUICK.perMetre;

/** Yellow when low and quicker than that, red when lower and half as quick again, green on the ground. */
export function landingTone(h: number, sink: number | null, landed: boolean): Tone {
  if (landed) return 'ok';
  if (sink === null || sink <= easySink(h) || h > QUICK.below) return 'calm';
  return h <= TOO_FAST.below && sink > easySink(h) * TOO_FAST.times ? 'bad' : 'warn';
}

/** Seconds to the ground at the present rate; null when not sinking or not known. */
export const secondsLeft = (h: number, sink: number | null): number | null => (sink === null || sink < HOVER ? null : h / sink);

/**
 * How high the ship reads while it stands: the game measures from the ship, not from its feet (a Constellation on
 * its pad says 8.4 m). Learned once a ship has stood for some seconds (the first readings still jump), kept on this PC only;
 * null until then.
 */
export const STOOD_MS = 3000;
const KEY = 'telemetry.standing';
export function standing(className: string, now?: number): number | null {
  let all: Record<string, number> = {};
  try { all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>; } catch { /* starts anew */ }
  if (now !== undefined && now < 60 && Math.abs((all[className] ?? -1) - now) > 0.2) localStorage.setItem(KEY, JSON.stringify({ ...all, [className]: now }));
  return now ?? all[className] ?? null;
}
