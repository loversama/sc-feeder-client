/**
 * One clock for every heart trace on screen: a single timer, however many there are, and none when nobody listens.
 */
import { stepsPerSecond } from '../../../shared/telemetry/heart-trace';

type Tick = (seconds: number) => void;
const listeners = new Set<Tick>();
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;
let card: boolean | undefined;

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

/** Call `tick` a few times a second with the time since the last call. Returns how to stop. */
export function onBeatClock(tick: Tick): () => void {
  listeners.add(tick);
  if (timer === undefined) {
    last = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      const seconds = (now - last) / 1000;
      last = now;
      for (const each of listeners) each(seconds);
    }, 1000 / stepsPerSecond(hasCard()));
  }
  return () => {
    listeners.delete(tick);
    if (listeners.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}
