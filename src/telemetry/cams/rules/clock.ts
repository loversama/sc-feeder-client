/**
 * One timer for the whole wall: it steps the heart traces, and twice a second lets everything that shows an age look
 * at the time. Nothing runs while the page is hidden.
 *
 * What a wall costs is the number of frames, not how much moves in one: about 3 % of a core each without a graphics
 * card. So everything moves in the same frame, new cam pictures too, and less often where there is no card.
 */
import { inject, onBeforeUnmount, onMounted, provide, ref, type InjectionKey, type Ref } from 'vue';
import { hasCard } from './lens';

type Step = (seconds: number) => void;
export type WallClock = {
  /** Reduced motion: traces stand still. */
  still: Ref<boolean>;
  /** 6 steps a second, 12 for the opened person (`large`); 4 for everybody without a graphics card. */
  join: (step: Step, large?: boolean) => () => void;
  /** Twice a second. Compare before you write: most of the time nothing has changed. */
  look: (fn: (now: number) => void) => () => void;
  /** Draw with the next step, so that pictures arriving at any time make no frames of their own. Once per step. */
  draw: (fn: () => void) => void;
};
const CLOCK: InjectionKey<WallClock> = Symbol('bodycam-clock');
const LOOK_MS = 500;
/** Milliseconds between two steps of a trace. */
export const stepMs = (card: boolean, large: boolean) => (card ? 1000 / (large ? 12 : 6) : 250);

export function provideWallClock(): WallClock {
  /** When each trace last moved. */
  const steps = new Map<Step, { large: boolean; last: number }>();
  const lookers = new Set<(now: number) => void>();
  const still = ref(false);
  let timer: ReturnType<typeof setInterval> | undefined;
  let looked = 0;
  let odd = false;
  const drawing = new Set<() => void>();
  let drawLater: ReturnType<typeof setTimeout> | undefined;
  /** The traces' timer runs: it draws too. */
  let ticking = false;
  const flush = () => {
    clearTimeout(drawLater);
    drawLater = undefined;
    for (const fn of drawing) fn();
    drawing.clear();
  };

  const go = () => {
    clearInterval(timer);
    timer = undefined;
    ticking = false;
    if (document.hidden || !(steps.size + lookers.size)) return;
    for (const s of steps.values()) s.last = performance.now();
    const moving = !still.value && steps.size > 0;
    const card = moving && hasCard();
    const both = card && [...steps.values()].some((s) => s.large);
    ticking = moving;
    timer = setInterval(() => {
      const t = performance.now();
      if (drawing.size) flush();
      if (moving) {
        odd = !odd;
        for (const [step, s] of steps) {
          if (both && odd && !s.large) continue;
          step((t - s.last) / 1000);
          s.last = t;
        }
      }
      if (t - looked < LOOK_MS - 20) return;
      looked = t;
      for (const fn of lookers) fn(Date.now());
    }, moving ? stepMs(card, both) : LOOK_MS);
  };
  let motion: MediaQueryList | undefined;
  const onMotion = () => {
    still.value = !!motion?.matches;
    go();
  };
  onMounted(() => {
    motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    motion.addEventListener('change', onMotion);
    document.addEventListener('visibilitychange', go);
    onMotion();
  });
  onBeforeUnmount(() => {
    clearInterval(timer);
    clearTimeout(drawLater);
    motion?.removeEventListener('change', onMotion);
    document.removeEventListener('visibilitychange', go);
  });
  const join = (step: Step, large = false) => {
    steps.set(step, { large, last: performance.now() });
    // The pace depends on whether anything moves.
    if (!timer || steps.size === 1 || large) go();
    return () => {
      steps.delete(step);
      if (!steps.size || large) go();
    };
  };
  const look = (fn: (now: number) => void) => {
    lookers.add(fn);
    if (!timer) go();
    return () => {
      lookers.delete(fn);
      if (!(steps.size + lookers.size)) go();
    };
  };
  const draw = (fn: () => void) => {
    drawing.add(fn);
    if (!ticking) drawLater ??= setTimeout(flush, stepMs(hasCard(), false));
  };
  const clock: WallClock = { still, join, look, draw };
  provide(CLOCK, clock);
  return clock;
}
export const useWallClock = () => inject(CLOCK)!;
