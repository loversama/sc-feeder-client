/**
 * The change from one page to another, by a click or by Auto. What stays glides, what is new settles into place, what has
 * left fades over it as its last picture. The page is complete and works from the first picture on; nothing waits for
 * the end. The values come from the look (shared/themes/motion.ts).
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

export const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
/** A panel that warns: at full strength from the first picture on, with nothing over it. */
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

/** The panels about other people. What they no longer share must not stand there a moment longer, not even fading. */
export const PRIVATE: ReadonlySet<string> = new Set(['org', 'party', 'bodycams']);

export const motionNow = () => motionOf(document.documentElement.dataset.theme ?? '');

export function settle(el: HTMLElement, m: Motion, at: Box, page: { w: number }): void {
  if (m.x || m.y || m.scale !== 1) el.animate({ transform: [startOf(m, at, page), 'none'] }, { duration: m.ms, easing: m.curve });
  if (m.special === 'shutter') shut(el, m);
  if (m.special === 'fields') for (const f of el.querySelectorAll('.scope.under > :first-child')) f.animate({ transform: ['scale(0.45)', 'none'], opacity: [0.2, 1] }, { duration: m.ms, easing: m.curve });
}
export function glide(el: HTMLElement, by: { x: number; y: number }, m: Motion): void {
  el.style.zIndex = '3';
  const a = el.animate({ transform: [`translate(${by.x}px, ${by.y}px)`, 'none'] }, { duration: m.ms, easing: m.curve });
  a.onfinish = a.oncancel = () => (el.style.zIndex = '');
}
/** Two plates over a panel that part at once. A panel with an alarm gets none: it is there at full strength. */
function shut(el: HTMLElement, m: Motion): void {
  if (alarmed(el)) return;
  for (const way of [-1, 1]) {
    const plate = document.createElement('i');
    plate.className = `th-shutter ${way < 0 ? 'up' : 'down'}`;
    plate.style.cssText = `position:absolute;z-index:4;pointer-events:none;left:0;right:0;height:50%;${way < 0 ? 'top:0' : 'bottom:0'}`;
    el.append(plate);
    const a = plate.animate({ transform: ['none', `translateY(${way * 101}%)`] }, { duration: m.ms, easing: m.curve, fill: 'forwards' });
    a.onfinish = a.oncancel = () => plate.remove();
  }
}
/** Takes a panel out of the page's order where it stands and lets it fade; `done` takes it away. Answers with the way to end it at once. */
export function leave(el: HTMLElement, at: Box, m: Motion, done: () => void): () => void {
  Object.assign(el.style, { position: 'absolute', gridArea: 'auto', left: `${at.x}px`, top: `${at.y}px`, width: `${at.w}px`, height: `${at.h}px`, zIndex: '2', pointerEvents: 'none' });
  el.inert = true;
  el.dataset.out = '';
  const a = el.animate({ opacity: [1, 0] }, { duration: m.out, fill: 'forwards' });
  a.onfinish = done;
  return () => {
    a.onfinish = null;
    done();
  };
}
