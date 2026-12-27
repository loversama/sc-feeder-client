/** The landing display's arithmetic (pure). Heights are metres under the gear, `sink` is metres a second downwards. */
import { ref } from 'vue';

export type Idea = 'line' | 'gear' | 'ring';
/** Trial only: which of the three drawings the Flight panel shows. */
export const idea = ref<Idea>('line');

export type Tone = 'calm' | 'warn' | 'bad' | 'ok';
/** Slower than this counts as hovering: no touchdown is foretold. */
export const HOVER = 0.3;

/** What a normal landing sinks at most at this height, m/s. Our own rule of thumb, not a number from the game. */
export const easySink = (h: number): number => 2 + h * 0.1;

/** Yellow when low and quick, red only when low and far too fast, green on the ground. */
export function landingTone(h: number, sink: number | null, landed: boolean): Tone {
  if (landed) return 'ok';
  if (sink === null || sink <= easySink(h) || h > 150) return 'calm';
  return h <= 50 && sink > easySink(h) * 1.5 ? 'bad' : 'warn';
}

/** Seconds to the ground at the present rate; null when not sinking or not known. */
export const secondsLeft = (h: number, sink: number | null): number | null => (sink === null || sink < HOVER ? null : h / sink);

/**
 * How high the ship reads while it stands: the game measures from the ship, not from its feet (a Constellation on
 * its pad says 8.4 m). Learned each time a ship stands; null until then.
 */
const KEY = 'telemetry.standing';
export function standing(className: string, now?: number): number | null {
  let all: Record<string, number> = {};
  try { all = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, number>; } catch { /* starts anew */ }
  if (now !== undefined && now < 60 && Math.abs((all[className] ?? -1) - now) > 0.2) localStorage.setItem(KEY, JSON.stringify({ ...all, [className]: now }));
  return now ?? all[className] ?? null;
}
