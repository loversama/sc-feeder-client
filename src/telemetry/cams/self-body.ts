/** Yourself on a wall of people: your own choice, also when nothing of your gear is known. */
import { computed, inject, type InjectionKey, type Ref } from 'vue';
import { bodyOf } from '../../../shared/telemetry/live-gear';
import type { GearBody } from '../../../shared/telemetry/gear-set';

export const SELF_BODY: InjectionKey<{ id: Ref<string | null>; body: Ref<GearBody> }> = Symbol('self-body');

/** The body somebody is drawn with: what their gear says; for yourself without gear, your choice; else male. */
export function useBodyOf(who: () => { id?: string; gear?: unknown }): Ref<GearBody> {
  const me = inject(SELF_BODY, null);
  return computed(() => {
    const { id, gear } = who();
    return !gear && me && id === me.id.value ? me.body.value : bodyOf(gear);
  });
}
