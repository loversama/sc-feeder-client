type Rect = { x: number; y: number; width: number; height: number };

/**
 * Saved window bounds, or undefined when they no longer land on a display (monitor unplugged or
 * rearranged): enough of the title bar must be on screen to grab the window.
 */
export function clampToDisplays(saved: Rect | undefined, displays: Rect[]): Rect | undefined {
  if (!saved || ![saved.x, saved.y, saved.width, saved.height].every(Number.isFinite)) return undefined;
  const ok = displays.some((d) => {
    const w = Math.min(saved.x + saved.width, d.x + d.width) - Math.max(saved.x, d.x);
    return w >= 120 && saved.y >= d.y - 8 && saved.y <= d.y + d.height - 40;
  });
  return ok ? { x: saved.x, y: saved.y, width: saved.width, height: saved.height } : undefined;
}
