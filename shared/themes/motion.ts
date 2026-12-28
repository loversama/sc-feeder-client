/**
 * How the pages of each look change: one mechanism (src/telemetry/layout/motion.ts), a few values per theme. Only
 * transform and opacity, 150 to 250 ms. The new page stands complete in its first picture, frames and titles at full strength,
 * what stands in them a little dim: it lights up and settles into place. The old one is gone at once: never two numbers on each other, never an empty page in between. Without values of its own a theme moves like Default.
 */
export interface Motion {
  /** how long the new panels take to settle, ms */
  ms: number;
  curve: string;
  /** how bright a new panel starts, 0 to 1, and how long it takes to full, ms */
  from: number;
  light: number;
  /** where a new panel starts, px and size; at the page's edge no further than a panel's own margin, or its words are cut */
  x: number;
  y: number;
  scale: number;
  /** the whole panel travels, frame and all; else only what stands in it */
  whole?: true;
  /** `sides`: panels left of the middle come from the left, the others from the right, by x */
  sides?: true;
  /** `shutter`: two plates part over every panel. `fields`: the shield sides under the ship spread out from it */
  special?: 'shutter' | 'fields';
}
export const BASE: Motion = { ms: 190, curve: 'cubic-bezier(0.2, 0, 0, 1)', from: 0.45, light: 150, x: 0, y: 6, scale: 1 };

const heavy: Partial<Motion> = { whole: true, ms: 210, y: -7, curve: 'cubic-bezier(0.3, 0, 0.15, 1)' };
const lock: Partial<Motion> = { whole: true, ms: 170, x: 10, y: 0, sides: true, curve: 'cubic-bezier(0.1, 0.7, 0.1, 1)', light: 110 };
const unfold: Partial<Motion> = { whole: true, ms: 220, y: 0, scale: 0.965 };
const OWN: Record<string, Partial<Motion>> = {
  // a hard shutter
  drake: { ms: 200, curve: 'cubic-bezier(0.6, 0, 0.2, 1)', from: 1, y: 0, special: 'shutter' },
  // one long soft light, nothing travels
  origin: { ms: 250, from: 0.15, light: 250, y: 0 },
  // the shield fields open from under the ship
  banu: { ms: 240, y: 4, special: 'fields' },
  // fighters: both halves lock in from the sides
  aegis: lock, anvil: lock,
  // machines: heavy plates come down
  argo: heavy, greycat: heavy, tumbril: heavy,
  // a racer: everything from one side, quickly
  mirai: { whole: true, ms: 150, x: -10, y: 0, light: 110, curve: 'cubic-bezier(0, 0.6, 0.1, 1)' },
  // grown, not built
  aopoa: unfold, esperia: unfold, gatac: unfold,
  // lunges at you
  vanduul: { whole: true, ms: 160, y: 0, scale: 1.03, light: 110, curve: 'cubic-bezier(0, 0.7, 0.2, 1)' },
};
export const motionOf = (theme: string): Motion => ({ ...BASE, ...OWN[theme] });
