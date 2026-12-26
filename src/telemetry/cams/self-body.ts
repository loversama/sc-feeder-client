/** Yourself among other people: your own choice, also when nothing of your gear is known. */
import { computed, inject, onScopeDispose, shallowReactive, type InjectionKey, type Ref } from 'vue';
import { bodyOf } from '../../../shared/telemetry/live-gear';
import type { GearBody } from '../../../shared/telemetry/gear-set';

/** The page's one of these (provideTelemetry). `ids`: the ids you go by, as each wall on the page knows them. */
export type SelfBody = { body: Ref<GearBody>; ids: Set<() => Array<string | null>> };
export const SELF_BODY: InjectionKey<SelfBody> = Symbol('self-body');
export const selfBody = (body: Ref<GearBody>): SelfBody => ({ body, ids: shallowReactive(new Set<() => Array<string | null>>()) });

/** A wall says which id is yours, for as long as it stands. */
export function useSelfIds(ids: () => Array<string | null>): void {
  const me = inject(SELF_BODY, null);
  if (!me) return;
  me.ids.add(ids);
  onScopeDispose(() => me.ids.delete(ids));
}

/** The body somebody is drawn with: what their gear says; for yourself without gear, your choice; else male. */
export function useBodyOf(who: () => { id?: string; gear?: unknown; self?: boolean }): Ref<GearBody> {
  const me = inject(SELF_BODY, null);
  return computed(() => {
    const { id, gear, self } = who();
    if (gear || !me) return bodyOf(gear);
    return self || (!!id && [...me.ids].some((of) => of().includes(id))) ? me.body.value : 'm';
  });
}
