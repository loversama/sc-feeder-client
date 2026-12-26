/**
 * Gear models that arrive while the page is open: only from the development builder (electron/modules/gear-build.ts),
 * so in any other run nothing here ever changes. What was drawn without them is drawn again, over the old picture.
 */
import { shallowRef } from 'vue';
import { STAND_IN } from '../../../shared/telemetry/gear-set';

export const gearBuilt = shallowRef<{ n: number; classes: readonly string[] }>({ n: 0, classes: [] });
const forgets: Array<() => void> = [];

/** Run before the views hear of new models: for pictures kept from before. */
export const onForget = (fn: () => void): void => void forgets.push(fn);

export function arrived(classes: readonly string[]): void {
  for (const forget of forgets) forget();
  gearBuilt.value = { n: gearBuilt.value.n + 1, classes };
}

/** `bare` (classes a view found no model for) without the ones that have one now. */
export const stillBare = (bare: ReadonlySet<string>, built: readonly string[]): Set<string> => new Set([...bare].filter((cls) => !built.includes(cls.toLowerCase())));

/** Classes that are known but have no model yet. Empty unless this PC builds its own models. */
export const gearPending = shallowRef<ReadonlySet<string>>(new Set());
export const waits = (cls?: string): boolean => !!cls && gearPending.value.has(cls.toLowerCase());
/** The stand-in undersuit brings the body: while it is missing there is no figure to draw at all. */
export const bodyWaits = (): boolean => waits(STAND_IN);

if (typeof window !== 'undefined') {
  window.voidlogTelemetry?.onGearBuilt?.(arrived);
  window.voidlogTelemetry?.onGearPending?.((classes) => (gearPending.value = new Set(classes)));
}
