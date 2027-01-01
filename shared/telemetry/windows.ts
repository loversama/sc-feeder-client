/** The separate Telemetry windows: their numbers and where a new one goes. Pure. */
import type { Rect } from '../window-places';

/** How many can be open at once. */
export const MAX_TELEMETRY_WINDOWS = 4;

/** Window 1 keeps the name the single separate window always had, so that its saved place and choices carry over. */
export const telemetryKey = (slot: number) => (slot === 1 ? 'telemetry' : (`telemetry${slot}` as 'telemetry2' | 'telemetry3' | 'telemetry4'));
export const TELEMETRY_SLOTS = Array.from({ length: MAX_TELEMETRY_WINDOWS }, (_, i) => i + 1);

/** The lowest number no open window has; null when all are open. */
export const freeSlot = (open: readonly number[]): number | null => TELEMETRY_SLOTS.find((n) => !open.includes(n)) ?? null;

/** How far a window stands from the one it would cover. */
export const STEP = 32;

/** `want`, moved step by step (down and right, else up and left) until it covers no other window's corner. */
export function besides(want: Rect, others: readonly Rect[], area: Rect): Rect {
  const free = (r: Rect) => !others.some((o) => Math.abs(o.x - r.x) < STEP / 2 && Math.abs(o.y - r.y) < STEP / 2);
  const inside = (v: number, from: number, room: number) => Math.round(Math.max(from, Math.min(v, from + Math.max(0, room))));
  if (free(want)) return want;
  for (const way of [1, -1])
    for (let i = 1; i <= MAX_TELEMETRY_WINDOWS; i++) {
      const r = { ...want, x: inside(want.x + way * i * STEP, area.x, area.width - want.width), y: inside(want.y + way * i * STEP, area.y, area.height - want.height) };
      if (free(r)) return r;
    }
  return want;
}

/** Narrower than this, a window beside another one is no use. */
export const MIN_BESIDE = 600;

/**
 * A place for a new window that covers none of `taken` (the app's other windows), or null when no screen has room.
 * `areas`: the screens' work areas, the one to try first in front. On each, right of the first taken window before
 * left of it.
 */
export function roomBeside(size: { width: number; height: number }, taken: readonly Rect[], areas: readonly Rect[]): Rect | null {
  for (const area of areas) {
    const end = area.x + area.width;
    // the stretches of this screen, left to right, that no window reaches into
    const used = taken
      .filter((r) => r.x < end && r.x + r.width > area.x && r.y < area.y + area.height && r.y + r.height > area.y)
      .sort((a, b) => a.x - b.x);
    const gaps: Array<{ from: number; to: number }> = [];
    let from = area.x;
    for (const r of used) {
      if (r.x - from >= MIN_BESIDE) gaps.push({ from, to: r.x });
      from = Math.max(from, r.x + r.width);
    }
    if (end - from >= MIN_BESIDE) gaps.push({ from, to: end });
    if (!gaps.length) continue;
    const first = taken[0];
    const right = first ? gaps.find((g) => g.from >= first.x + first.width) : undefined;
    const gap = right ?? gaps[gaps.length - 1];
    const width = Math.min(size.width, gap.to - gap.from);
    const height = Math.min(size.height, area.height);
    // against the window it stands beside: the left edge of its stretch, or the right edge when it is left of it
    const leftOfFirst = !!first && gap.to <= first.x;
    const y = Math.max(area.y, Math.min(first?.y ?? area.y + (area.height - height) / 2, area.y + area.height - height));
    return { x: Math.round(leftOfFirst ? gap.to - width : gap.from), y: Math.round(y), width, height };
  }
  return null;
}
