/**
 * One clock for every heart trace on screen: a single timer, however many there are, and none when nobody listens.
 */
import { STEPS } from '../../../shared/telemetry/heart-trace';

type Tick = (seconds: number) => void;
const listeners = new Set<Tick>();
let timer: ReturnType<typeof setInterval> | undefined;
let last = 0;

/** Call `tick` STEPS times a second with the time since the last call. Returns how to stop. */
export function onBeatClock(tick: Tick): () => void {
  listeners.add(tick);
  if (timer === undefined) {
    last = performance.now();
    timer = setInterval(() => {
      const now = performance.now();
      const seconds = (now - last) / 1000;
      last = now;
      for (const each of listeners) each(seconds);
    }, 1000 / STEPS);
  }
  return () => {
    listeners.delete(tick);
    if (listeners.size) return;
    clearInterval(timer);
    timer = undefined;
  };
}
