/**
 * Gear models that arrive while the page is open: only from the development builder (electron/modules/gear-build.ts),
 * so in any other run nothing here ever changes. What was drawn without them is drawn again, over the old picture.
 */
import { shallowRef } from 'vue';
import { STAND_IN, type GearBody } from '../../../shared/telemetry/gear-set';
import type { KitView } from '../../../shared/telemetry/kit';
import { LOCAL3D_OFF, type Local3dState, type Local3dWait } from '../../../shared/local3d';

export const gearBuilt = shallowRef<{ n: number; classes: readonly string[] }>({ n: 0, classes: [] });
const forgets: Array<(classes: readonly string[]) => void> = [];

/** Run before the views hear of new models: for pictures kept from before. No classes: every model changed. */
export const onForget = (fn: (classes: readonly string[]) => void): void => void forgets.push(fn);

export function arrived(classes: readonly string[]): void {
  for (const forget of forgets) forget(classes);
  gearBuilt.value = { n: gearBuilt.value.n + 1, classes };
}

/** `bare` (classes a view found no model for) without the ones that have one now; none are after 2D and 3D changed. */
export const stillBare = (bare: ReadonlySet<string>, built: readonly string[]): Set<string> => new Set(built.length ? [...bare].filter((cls) => !built.includes(cls.toLowerCase())) : []);

/**
 * 3D built on this PC (electron/modules/local3d.ts). Without the app's bridge (tests, previews) the figure is 3D as
 * it always was.
 */
export const local3d = shallowRef<Local3dState>(typeof window !== 'undefined' && window.voidlogLocal3d ? LOCAL3D_OFF : { ...LOCAL3D_OFF, on: true });
export function setLocal3d(state: Local3dState): void {
  const changed = state.on !== local3d.value.on;
  local3d.value = state;
  // pictures kept from the other way of showing go, and everything on screen is drawn again
  if (changed) arrived([]);
}

/** `cls.body` of what is known but has no model yet. Empty unless this PC builds its own models. */
export const gearPending = shallowRef<ReadonlySet<string>>(new Set());
/** Why the builder waits. */
export const gearWaiting = shallowRef<Local3dWait | null>(null);
export function waits(cls?: string, body?: GearBody): boolean {
  if (!cls || !local3d.value.on) return false;
  const c = cls.toLowerCase();
  return [body ?? 'm', body ?? 'f', 's'].some((b) => gearPending.value.has(`${c}.${b}`));
}
/** The stand-in undersuit brings the body: while it is missing there is no figure to draw at all. */
export const bodyWaits = (body: GearBody): boolean => waits(STAND_IN, body);

const WORN = ['helmet', 'core', 'arms', 'legs', 'undersuit'] as const;
/**
 * Is the drawn person shown instead of the figure? Only for what is worn: a figure without its chest plate would be
 * wrong. A gun, gadget or backpack (or a helmet that is carried) is added when it is built, so that one picked up
 * just now does not turn the figure flat: nothing is built while the game runs.
 */
export function holdsBack(kit: KitView | null | undefined, body: GearBody): boolean {
  const off = ['hand', 'belt'].includes(kit?.helmetAt ?? '');
  return bodyWaits(body) || WORN.some((slot) => {
    const item = kit?.slots[slot];
    return !!item && !item.lost && !(slot === 'helmet' && off) && waits(item.cls, body);
  });
}

if (typeof window !== 'undefined') {
  window.voidlogTelemetry?.onGearBuilt?.(arrived);
  window.voidlogTelemetry?.onGearPending?.((keys) => (gearPending.value = new Set(keys)));
  window.voidlogTelemetry?.onGearWaiting?.((why) => (gearWaiting.value = why));
  window.voidlogLocal3d?.onState(setLocal3d);
  void window.voidlogLocal3d?.state().then((state) => state && setLocal3d(state));
}
