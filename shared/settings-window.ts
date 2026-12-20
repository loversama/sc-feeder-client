/**
 * Size and first place of the Settings window. A saved place (window-places) always wins; this is only
 * for the first opening, or when reopening where it was is switched off.
 */
import type { Rect } from './window-places';

/** Below this the sidebar and a card no longer fit side by side. */
export const SETTINGS_MIN = { width: 640, height: 480 } as const;

/**
 * Centred on the given work area (the main window's monitor): 55 % of its width within 820 to 1040 px,
 * 80 % of its height within 600 to 780 px, never larger than the work area less a margin, never smaller
 * than the minimum.
 */
export function settingsDefaultBounds(workArea: Rect): Rect {
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const width = Math.max(SETTINGS_MIN.width, Math.min(clamp(Math.round(workArea.width * 0.55), 820, 1040), workArea.width - 40));
  const height = Math.max(SETTINGS_MIN.height, Math.min(clamp(Math.round(workArea.height * 0.8), 600, 780), workArea.height - 40));
  return {
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    y: workArea.y + Math.round((workArea.height - height) / 2),
  };
}
