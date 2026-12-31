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
