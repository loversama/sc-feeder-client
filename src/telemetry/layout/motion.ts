/**
 * The one rule for motion on every page: these values and no others. A panel that stays glides to its new place,
 * what is gone fades out, what is new fades in. Only transform, opacity and, for a growing frame, clip-path.
 */
export const GLIDE = 220; // ms, after a click
export const GLIDE_AUTO = 280; // Auto switches by itself: the eye needs a little longer
export const OUT = 90;
export const IN = 140, IN_FROM = 60;
export const CURVE = 'cubic-bezier(0.2, 0, 0, 1)';
/** A panel whose place or size changes by less than this stays put. */
export const STILL = 4;

/** Panels about the same thing under another name: they glide into each other. */
const SUBJECT: Record<string, string> = { footvitals: 'vitals', foottrends: 'trends' };
export const subject = (id: string) => SUBJECT[id] ?? id;

/** How long a new state must hold before Auto switches to it: longer to go straight back, so it doesn't flutter. */
export const autoHold = (to: string, before: string, sinceSwitch: number) => (to === before && sinceSwitch < 4000 ? 2000 : 600);

export const still = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches || document.visibilityState === 'hidden';

export type Box = { x: number; y: number; w: number; h: number };

/** Glide from where a panel was to where it now is. Sizes are in the page's own pixels. */
export function glide(el: HTMLElement, from: Box, to: Box, ms: number) {
  const dx = from.x - to.x, dy = from.y - to.y;
  if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(from.w - to.w), Math.abs(from.h - to.h)) < STILL) return;
  // text is never stretched: the content has its final size at once, a growing frame uncovers it
  const right = Math.max(0, to.w - from.w), bottom = Math.max(0, to.h - from.h);
  const frame = right || bottom ? { clipPath: [`inset(0px ${right}px ${bottom}px 0px)`, 'inset(0px 0px 0px 0px)'] } : {};
  // the one with the farther way lies on top
  el.style.zIndex = String(1 + Math.round(Math.hypot(dx, dy)));
  const a = el.animate({ transform: [`translate(${dx}px, ${dy}px)`, 'none'], ...frame }, { duration: ms, easing: CURVE });
  a.onfinish = () => (el.style.zIndex = '');
}

export const fadeIn = (el: HTMLElement) => el.animate({ opacity: [0, 1] }, { duration: IN, delay: IN_FROM, fill: 'backwards' });
export const fadeOut = (el: HTMLElement) => el.animate({ opacity: [1, 0] }, { duration: OUT, fill: 'forwards' });
