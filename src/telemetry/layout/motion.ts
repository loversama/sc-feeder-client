/**
 * The change from one page to another, by a click or by Auto. What stays glides, what is new lights up and settles into
 * place, what has left is gone at once: numbers never stand over numbers. The page is complete and works from the first
 * picture on; nothing waits for the end. The values come from the look (shared/themes/motion.ts).
 */
import { motionOf, type Motion } from '../../../shared/themes/motion';

export type Box = { x: number; y: number; w: number; h: number };

/** A panel that moves less than this stays put. */
const STILL = 4;
/** A panel that stays only glides when it goes at most this share of the page's width and height; from farther it is simply there. */
const NEAR = 0.4;
export function glides(from: Box, to: Box, page: { w: number; h: number }): { x: number; y: number } | null {
  const x = from.x - to.x, y = from.y - to.y;
  if (Math.max(Math.abs(x), Math.abs(y)) < STILL) return null;
  return Math.abs(x + (from.w - to.w) / 2) <= NEAR * page.w && Math.abs(y + (from.h - to.h) / 2) <= NEAR * page.h ? { x, y } : null;
}

/** A panel that warns: at full strength from the first picture on, standing still, with nothing over it. */
export const alarmed = (el: Element) => !!el.querySelector(':scope > .t-bad, :scope > .t-warn');

/** Where a new panel starts. */
export function startOf(m: Motion, at: Box, page: { w: number }): string {
  const x = m.sides ? (at.x + at.w / 2 < page.w / 2 ? -m.x : m.x) : m.x;
  return `translate(${x}px, ${m.y}px)${m.scale === 1 ? '' : ` scale(${m.scale})`}`;
}

/** How long a new state must hold before Auto follows, ms: short when the ship is gone, long to go straight back, so that it never flutters. */
export const autoHold = (to: string, before: string, sinceSwitch: number, shipGone = false) => (to === before && sinceSwitch < 4000 ? 2000 : shipGone ? 300 : 600);

/** Reduced motion, or a window nobody sees: straight to the end. */
export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches || document.visibilityState === 'hidden';

export const motionNow = () => motionOf(document.documentElement.dataset.theme ?? '');

/** Everything a change moves. */
export const MOVED = '.wg-i, .th-shutter, .scope.under > *, .tl-panel > .in > .body';

/** Frame, title and ground of a new panel are there at once; what it says lights up. In some looks the whole panel travels. */
export function settle(el: HTMLElement, m: Motion, at: Box, page: { w: number }): void {
  const body = el.querySelector<HTMLElement>(':scope > .tl-panel > .in > .body') ?? el;
  if (m.x || m.y || m.scale !== 1) (m.whole ? el : body).animate({ transform: [startOf(m, at, page), 'none'] }, { duration: m.ms, easing: m.curve });
  if (m.from < 1) body.animate({ opacity: [m.from, 1] }, { duration: m.light });
  if (m.special === 'shutter') shut(el, m);
  if (m.special === 'fields') for (const f of el.querySelectorAll('.scope.under > :first-child')) f.animate({ transform: ['scale(0.45)', 'none'], opacity: [0.2, 1] }, { duration: m.ms, easing: m.curve });
}
export function glide(el: HTMLElement, by: { x: number; y: number }, m: Motion): void {
  el.style.zIndex = '3';
  const a = el.animate({ transform: [`translate(${by.x}px, ${by.y}px)`, 'none'] }, { duration: m.ms, easing: m.curve });
  a.onfinish = a.oncancel = () => (el.style.zIndex = '');
}
/** Two plates over a panel that part at once. */
function shut(el: HTMLElement, m: Motion): void {
  for (const way of [-1, 1]) {
    const plate = document.createElement('i');
    plate.className = `th-shutter ${way < 0 ? 'up' : 'down'}`;
    plate.style.cssText = `position:absolute;z-index:4;pointer-events:none;left:0;right:0;height:50%;${way < 0 ? 'top:0' : 'bottom:0'}`;
    el.append(plate);
    const a = plate.animate({ transform: ['none', `translateY(${way * 101}%)`] }, { duration: m.ms, easing: m.curve, fill: 'forwards' });
    a.onfinish = a.oncancel = () => plate.remove();
  }
}
/** Reduced motion, or a hidden window: what still moves is at its end now. */
export function halt(grid: HTMLElement): void {
  for (const a of grid.getAnimations({ subtree: true })) if ((a.effect as KeyframeEffect).target?.matches(MOVED) && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)) a.cancel();
  for (const plate of grid.querySelectorAll('.th-shutter')) plate.remove();
}
