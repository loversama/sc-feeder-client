/**
 * The overlays' effects: steps shared/overlay/overlay-effects on every change of what is shown, and keeps the
 * motion itself (finite, only transform and opacity). Nothing runs while nothing happens: a timer a second only
 * while a jump counts down, one for the moment an "Arrived" goes away, and the slow beat of a low hull or health.
 */
import { onBeforeUnmount, ref, shallowRef, watch, type Ref } from 'vue';
import { LOW_HEALTH, LOW_HULL, stepEffects, type EffectsMode, type EffectsState, type Fx, type Subject } from '../../../shared/overlay/overlay-effects';

const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The slow red pulse of a low hull or health: <html data-beat> goes through these brightnesses, one every BEAT_MS
 * (a breath in 2 s, two redraws a second). An endless CSS animation or a transition would redraw every frame for as
 * long as somebody stays low.
 */
const BEAT_MS = 500;
const BREATH = ['0', '1', '2', '1'];
const isLow = (s: Subject) =>
  s.kind === 'ship' ? s.ship.hull !== null && s.ship.hull < LOW_HULL : (s.person.status === 'foot' || s.person.status === 'ship') && s.person.health !== null && s.person.health < LOW_HEALTH;

/** `subjects` null = nothing is shown (not live, hidden): what comes next are first values again. */
export function useOverlayFx(subjects: () => Subject[] | null, mode: () => EffectsMode | undefined) {
  const fx = shallowRef<Record<string, Fx>>({});
  const now = ref(Date.now());
  const calm = ref(false);
  let state: EffectsState | null = null;
  let last: Subject[] = [];
  let ending: ReturnType<typeof setTimeout> | undefined;
  let ticking: ReturnType<typeof setInterval> | undefined;
  let beating: ReturnType<typeof setInterval> | undefined;
  let phase = 0;
  const beat = (on: boolean) => {
    if (on && !beating) beating = setInterval(() => document.documentElement.setAttribute('data-beat', BREATH[++phase % BREATH.length]), BEAT_MS);
    else if (!on && beating) {
      beating = void clearInterval(beating);
      document.documentElement.removeAttribute('data-beat');
    }
  };

  function step(list: Subject[] | null) {
    clearTimeout(ending);
    const m = mode() ?? 'on';
    calm.value = m === 'calm' || still();
    if (!list || m === 'off') {
      state = null;
      fx.value = {};
    } else {
      now.value = Date.now();
      last = list;
      state = stepEffects(state, now.value, list);
      fx.value = state.fx;
      if (state.nextAt !== null) ending = setTimeout(() => step(last), state.nextAt - now.value + 20);
    }
    beat(!!state && !calm.value && !!list?.some(isLow));
    const counting = Object.values(fx.value).some((f) => f.jump?.trip.stage === 'travelling' && f.jump.trip.eta !== null);
    if (counting && !ticking) ticking = setInterval(() => (now.value = Date.now()), 1000);
    else if (!counting && ticking) ticking = void clearInterval(ticking);
  }
  watch([subjects, mode], ([list]) => step(list), { immediate: true });
  onBeforeUnmount(() => (clearTimeout(ending), clearInterval(ticking), beat(false)));
  return { fx, now, calm };
}

/** Plays when `n` goes up (not on mounting: a row that is drawn anew says nothing new). */
export function useReplay(n: () => number | undefined, el: Ref<Element | null>, play: (el: Element) => void) {
  watch(n, (v, before) => v !== undefined && v > (before ?? 0) && el.value && play(el.value), { flush: 'post' });
}

/** `times` blinks of `each` ms. */
export function blink(el: Element, times: number, each: number, peak = 1) {
  const frames: Keyframe[] = [];
  for (let i = 0; i < times; i++) frames.push({ opacity: 0, offset: i / times }, { opacity: peak, offset: (i + 0.25) / times }, { opacity: 0, offset: (i + 0.85) / times });
  frames.push({ opacity: 0, offset: 1 });
  el.animate(frames, { duration: times * each });
}
/** The colour without a blink: comes and goes once, slowly (Calm, and past the flash limit). */
export const tint = (el: Element, peak = 0.7) => el.animate([{ opacity: 0 }, { opacity: peak, offset: 0.3 }, { opacity: peak * 0.6, offset: 0.6 }, { opacity: 0 }], { duration: 1400 });
export function shake(el: Element, px: number) {
  el.animate([0, -1, 1, -0.8, 0.7, -0.4, 0.2, 0].map((k) => ({ transform: `translateX(${(k * px).toFixed(1)}px)` })), { duration: 380 });
}
