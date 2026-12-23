/**
 * Which of the two windows of the app (the small feed window and the big window) open with it, and where the
 * big one goes the first time. Pure; tested with made-up saves and screens.
 *
 * Both, unless we are sure of the player's choice.
 */
import { fitInto, type Rect } from './window-places';

/** Bumped only if everybody should get both windows once more. */
export const BOTH_ONCE = 1;

export type Windows = { feed: boolean; main: boolean };
/** As read from disk: anything can be in there. */
export type StartSaved = { once?: unknown; restore?: unknown; feed?: unknown; main?: unknown };

const BOTH: Windows = { feed: true, main: true };

/** What a start opens. `once`: the mark left by the first start that opened both. */
export function startWindows(s: StartSaved): Windows {
  if (s.once !== BOTH_ONCE || s.restore === false) return { ...BOTH };
  return openWindows(s.feed, s.main);
}

/** What the tray icon or a second start brings forward in a running app: what is open, else both. */
export function openWindows(feed: unknown, main: unknown): Windows {
  if (typeof feed !== 'boolean' || typeof main !== 'boolean' || (!feed && !main)) return { ...BOTH };
  return { feed, main };
}

/** The window buttons sit in the top right corner: this much of it must not be covered. */
export const BUTTONS = { width: 200, height: 40 };
const GAP = 8;
/** The big window's smallest width. */
const NARROWEST = 420;
const WIDEST = 1440;

export const covers = (a: Rect, b: Rect) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
export const buttonsOf = (r: Rect): Rect => ({ x: r.x + r.width - BUTTONS.width, y: r.y, width: BUTTONS.width, height: BUTTONS.height });
/** The feed may have the focus, so lie in front: it leaves the big window's buttons free. Else the big one stays in front. */
export const feedMayBeInFront = (feed: Rect, main: Rect) => !covers(buttonsOf(main), feed);
const middle = (from: number, room: number, size: number) => from + Math.max(0, Math.round((room - size) / 2));

/**
 * First places, for a big window that has none yet. `feed`: where the feed is (its saved place, or its default
 * one). `feedMayMove`: it has no saved place, so the two are set side by side and centred as a pair.
 * The big window gets the feed's top edge and height.
 */
export function firstPlaces(area: Rect, feed: Rect, feedMayMove: boolean): { feed: Rect; main: Rect; beside: boolean } {
  const height = Math.min(feed.height, area.height);
  const width = Math.min(WIDEST, area.width - 80);
  const y = Math.min(Math.max(feed.y, area.y), area.y + area.height - height);
  if (feedMayMove) {
    const w = Math.min(WIDEST, area.width - feed.width - 3 * GAP);
    if (w >= NARROWEST) {
      const x = middle(area.x, area.width, w + GAP + feed.width);
      return { feed: { ...feed, x: x + w + GAP }, main: { x, y, width: w, height }, beside: true };
    }
  }
  const left = feed.x - area.x - GAP;
  const right = area.x + area.width - (feed.x + feed.width) - GAP;
  if (Math.max(left, right) >= NARROWEST) {
    const w = Math.min(width, Math.max(left, right));
    const x = right >= left ? feed.x + feed.width + GAP : feed.x - GAP - w;
    return { feed, main: fitInto({ x, y, width: w, height }, area), beside: true };
  }
  // No room beside it: behind the feed, at whichever edge keeps the window buttons clear.
  const at = [area.x + area.width - width, area.x].map((x) => ({ x, y, width, height }));
  return { feed, main: at.find((r) => !covers(buttonsOf(r), feed)) ?? at[0], beside: false };
}
