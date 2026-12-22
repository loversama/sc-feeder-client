/**
 * Where windows belong (pure; tested with made-up monitors).
 *
 * A place is kept relative to its monitor, and the monitor is remembered by what it is (name, size, scale,
 * position), because Windows hands out new ids after a restart, a driver update or a re-plugged cable.
 */
export type Rect = { x: number; y: number; width: number; height: number };
export type Monitor = { id: number; label?: string; bounds: Rect; workArea: Rect; scaleFactor: number; primary?: boolean };
export type MonitorPrint = { id: number; label: string; width: number; height: number; scale: number; x: number; y: number };

export type Place = {
  monitor: MonitorPrint;
  /** Normal (not maximised) size, and position from the top left of the monitor's work area, in DIP. */
  x: number;
  y: number;
  width: number;
  height: number;
  maximized: boolean;
  fullScreen: boolean;
  onTop: boolean;
};

export const printOf = (m: Monitor): MonitorPrint => ({ id: m.id, label: m.label ?? '', width: m.bounds.width, height: m.bounds.height, scale: m.scaleFactor, x: m.bounds.x, y: m.bounds.y });

/** Real pixels: stays the same when only the Windows scaling setting changes. Either way round, for rotation. */
const pixels = (w: number, h: number, s: number) => [Math.round(w * s), Math.round(h * s)].sort((a, b) => a - b);
const near = (a: number[], b: number[]) => a.every((v, i) => Math.abs(v - b[i]) <= 4);

/**
 * The connected monitor a print was taken from, or null. The name plus the panel's pixels identify it. Twins
 * (two of the same model) are told apart by position, then by id. Without a name, the same pixels must come
 * with the same id or the same position. The id alone is never enough: it may now belong to another monitor.
 */
export function findMonitor(p: MonitorPrint, monitors: Monitor[]): Monitor | null {
  let best: { m: Monitor; score: number } | null = null;
  for (const m of monitors) {
    const samePanel = near(pixels(p.width, p.height, p.scale), pixels(m.bounds.width, m.bounds.height, m.scaleFactor));
    if (!samePanel) continue;
    const named = !!p.label && p.label === m.label;
    if (p.label && m.label && !named) continue;
    const samePos = p.x === m.bounds.x && p.y === m.bounds.y;
    const sameId = p.id === m.id;
    if (!named && !samePos && !sameId) continue;
    const score = (named ? 8 : 0) + (samePos ? 4 : 0) + (sameId ? 2 : 0) + (p.scale === m.scaleFactor ? 1 : 0);
    if (!best || score > best.score) best = { m, score };
  }
  return best?.m ?? null;
}

const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

/** The monitor a window is mostly on (the primary one when it is on none). */
export function monitorOf(r: Rect, monitors: Monitor[]): Monitor {
  return monitors.reduce((best, m) => (overlap(r, m.bounds) > overlap(r, best.bounds) ? m : best), monitors.find((m) => m.primary) ?? monitors[0]);
}

/** Enough of the title bar is on a screen to grab the window. */
export const isReachable = (r: Rect, monitors: Monitor[]) =>
  monitors.some((m) => overlap({ x: r.x, y: r.y, width: r.width, height: 32 }, m.workArea) >= Math.min(120, r.width) * 16 && r.y >= m.workArea.y - 8);

/** Fully inside a work area; only as large as fits. */
export function fitInto(r: Rect, area: Rect): Rect {
  const width = Math.min(r.width, area.width);
  const height = Math.min(r.height, area.height);
  return { width, height, x: Math.round(Math.max(area.x, Math.min(r.x, area.x + area.width - width))), y: Math.round(Math.max(area.y, Math.min(r.y, area.y + area.height - height))) };
}

export function takePlace(bounds: Rect, flags: { maximized: boolean; fullScreen: boolean; onTop: boolean }, monitors: Monitor[], shownOn?: Monitor): Place {
  // A maximised window's normal bounds may still be on the monitor it came from: the one it fills counts.
  const home = monitorOf(bounds, monitors);
  const m = shownOn ?? home;
  if (m.id !== home.id) bounds = fitInto({ ...bounds, x: m.workArea.x + (m.workArea.width - bounds.width) / 2, y: m.workArea.y + (m.workArea.height - bounds.height) / 2 }, m.workArea);
  return { monitor: printOf(m), x: bounds.x - m.workArea.x, y: bounds.y - m.workArea.y, width: bounds.width, height: bounds.height, ...flags };
}

export type Resolved = { bounds: Rect; monitor: Monitor; /** its own monitor is not there: shown elsewhere for now */ displaced: boolean; why: string };

/** Where to put a window now. Never off screen. */
/** A window's smallest size, never more than the screen it is on can show. */
export const minimumFor = (min: { width: number; height: number }, area: { width: number; height: number }) => ({ width: Math.min(min.width, area.width), height: Math.min(min.height, area.height) });

export function resolvePlace(p: Place, monitors: Monitor[], min: { width: number; height: number } = { width: 200, height: 150 }): Resolved {
  const own = findMonitor(p.monitor, monitors);
  const m = own ?? monitors.find((x) => x.primary) ?? monitors[0];
  const least = minimumFor(min, m.workArea);
  const size = { width: Math.max(least.width, p.width), height: Math.max(least.height, p.height) };
  const grown = size.width > p.width || size.height > p.height;
  const wanted: Rect = { x: m.workArea.x + p.x, y: m.workArea.y + p.y, ...size };
  if (!own) return { bounds: fitInto(wanted, m.workArea), monitor: m, displaced: true, why: 'its monitor is not connected' };
  const unchanged = p.monitor.width === m.bounds.width && p.monitor.height === m.bounds.height;
  // Exactly where it was, even when it hangs over an edge on purpose, as long as it can be grabbed.
  // One that had to grow may now hang over an edge it never did.
  if (unchanged && !grown && isReachable(wanted, monitors)) return { bounds: wanted, monitor: m, displaced: false, why: 'same monitor' };
  return { bounds: fitInto(wanted, m.workArea), monitor: m, displaced: false, why: unchanged ? (grown ? 'it was smaller than the smallest size' : 'it would have been out of reach') : 'the monitor changed size or rotation' };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
/** A place read from disk, or null when it is not one. */
export function readPlace(x: unknown): Place | null {
  const p = x as Place | null;
  const m = p?.monitor;
  if (!p || !m || ![p.x, p.y, p.width, p.height, m.id, m.width, m.height, m.scale, m.x, m.y].every(isNum) || p.width < 50 || p.height < 50) return null;
  return { monitor: { id: m.id, label: String(m.label ?? ''), width: m.width, height: m.height, scale: m.scale, x: m.x, y: m.y }, x: p.x, y: p.y, width: p.width, height: p.height, maximized: p.maximized === true, fullScreen: p.fullScreen === true, onTop: p.onTop === true };
}
