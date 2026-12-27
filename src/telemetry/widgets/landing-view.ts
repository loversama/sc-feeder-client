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

/** Yellow when low and quicker than that, red when lower and half as quick again, green on the ground. A rate that is `worked` out never turns red. */
export function landingTone(h: number, sink: number | null, landed: boolean, worked = false): Tone {
  if (landed) return 'ok';
  if (sink === null || sink <= easySink(h) || h > QUICK.below) return 'calm';
  return !worked && h <= TOO_FAST.below && sink > easySink(h) * TOO_FAST.times ? 'bad' : 'warn';
}

/** [ms, height as the game reads it, the ship's speed], oldest first. */
export type HeightSample = [at: number, height: number, speed: number | null];
const WINDOW_MS = 2000;
/** The samples still of use once `s` has come in. */
export const keepHeight = (was: HeightSample[], s: HeightSample): HeightSample[] => [...was.filter(([at]) => at < s[0] && s[0] - at <= WINDOW_MS), s];
/**
 * Some ships send no sink rate (seven of eight recorded 600i landings): worked out from the heights of the last 2 s. Null as
 * soon as they don't lie on one line, have a gap, or change quicker than the ship flies: then the ground jumped (the edge of
 * a pad, a rock), not the ship. Against the game's own rate in the recordings: off by 0.2 m/s in the middle, 2.4 in nine of ten.
 */
export function sinkFromHeights(w: HeightSample[]): number | null {
  if (w.length < 4 || w[w.length - 1][0] - w[0][0] < 1200) return null;
  const fastest = Math.max(...w.map(([, , v]) => v ?? Infinity));
  for (let i = 1; i < w.length; i++) {
    const s = (w[i][0] - w[i - 1][0]) / 1000;
    if (s > 1 || Math.abs(w[i][1] - w[i - 1][1]) > (fastest + 3) * Math.max(s, 0.2) + 0.5) return null;
  }
  const t = w.map(([at]) => (at - w[0][0]) / 1000);
  const mt = t.reduce((a, b) => a + b) / w.length, mh = w.reduce((a, [, h]) => a + h, 0) / w.length;
  const slope = w.reduce((a, [, h], i) => a + (t[i] - mt) * (h - mh), 0) / t.reduce((a, x) => a + (x - mt) ** 2, 0);
  const off = Math.max(...w.map(([, h], i) => Math.abs(h - mh - slope * (t[i] - mt))));
  return off > Math.max(0.6, 0.15 * Math.abs(slope)) || Math.abs(slope) > fastest + 1 ? null : -slope || 0;
}

/** The rate goes at once when the heights jump and comes back after this long without a jump, so it doesn't blink over rough ground. */
const CALM_MS = 1000;
export type WorkedOut = { last: HeightSample[]; /** Since when there is a rate, 0 = there is none. */ since: number; sink: number | null };
export const NO_HEIGHTS: WorkedOut = { last: [], since: 0, sink: null };
export function stepHeights(was: WorkedOut, s: HeightSample): WorkedOut {
  const last = keepHeight(was.last, s), sink = sinkFromHeights(last);
  const since = sink === null ? 0 : was.since || s[0];
  return { last, since, sink: since && s[0] - since >= CALM_MS ? sink : null };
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
