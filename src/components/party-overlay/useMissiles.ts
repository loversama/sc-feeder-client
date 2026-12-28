/** Which rows of the overlay show the missile (shared/telemetry/missile.ts). */
import { onBeforeUnmount, shallowRef, watch } from 'vue';
import { stepShown, type MissileLamp, type MissileShown } from '../../../shared/telemetry/missile';

export function useMissiles(lamps: () => Record<string, MissileLamp>) {
  const shown = shallowRef<Record<string, number>>({});
  let state: MissileShown | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heard = 0;
  let last: Record<string, MissileLamp> = {};
  function step() {
    clearTimeout(timer);
    const now = Date.now();
    state = stepShown(state, last, now, heard);
    // the same rows again draw nothing
    if (Object.keys(state.from).join() !== Object.keys(shown.value).join()) shown.value = state.from;
    if (state.next !== null) timer = setTimeout(step, state.next - now + 20);
  }
  watch(lamps, (l) => ((last = l), (heard = Date.now()), step()), { immediate: true });
  onBeforeUnmount(() => clearTimeout(timer));
  return shown;
}
