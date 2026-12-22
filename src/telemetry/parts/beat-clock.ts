/**
 * One clock for every heart trace on screen: a single timer, however many there are, and none when nobody listens
 * or nobody looks at the page.
 */
import { stepsPerSecond } from '../../../shared/telemetry/heart-trace';

type Tick = (seconds: number) => void;
const listeners = new Set<Tick>();
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;
let card: boolean | undefined;
/** Who has said that nobody looks at their page. */
const away = new Set<symbol>();

/** A graphics card does the drawing. Software rendering gets no context here. */
function hasCard(): boolean {
  // Asked once: every try costs a graphics context.
  if (card === undefined) {
    const gl = document.createElement('canvas').getContext('webgl', { failIfMajorPerformanceCaveat: true });
    card = !!gl;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return card;
}

/** Run the timer exactly while someone listens and looks. */
function sync(): void {
  if (!listeners.size || away.size) {
    clearInterval(timer);
    timer = undefined;
    return;
  }
  if (timer !== undefined) return;
  // From now: the time nobody looked is not made up.
  last = performance.now();
  timer = setInterval(() => {
    const now = performance.now();
    const seconds = (now - last) / 1000;
    last = now;
    for (const each of listeners) each(seconds);
  }, 1000 / stepsPerSecond(hasCard()));
}

/** `who` says whether anybody looks at its page; while one says no, every heart stands still. Say true when going away. */
export function beatSeen(who: symbol, looking: boolean): void {
  if (looking) away.delete(who);
  else away.add(who);
  sync();
}

/** Call `tick` a few times a second with the time since the last call. Returns how to stop. */
export function onBeatClock(tick: Tick): () => void {
  listeners.add(tick);
  sync();
  return () => {
    listeners.delete(tick);
    sync();
  };
}
