/** Where the compass window stands. No Electron import; everything in the desktop's own (scaled) coordinates. */
export type Rect = { x: number; y: number; width: number; height: number };
export type Screen = { id: number; bounds: Rect };

/** Bigger pictures get a bigger compass: 1 up to 1080 lines, 1.2 at 1440, 1.5 at most. */
export const zoomFor = (height: number) => Math.round(Math.min(1.5, Math.max(1, 1 + (height / 1080 - 1) * 0.6)) * 20) / 20;

/**
 * The screen picked by hand wins. Else the game's own picture, wherever its window is: at its top, inside it. Without
 * a known game window, the primary screen.
 */
export function compassArea(screens: Screen[], primary: Screen, chosen: number, game: Rect | null): Rect {
  return (chosen && screens.find((s) => s.id === chosen)?.bounds) || game || primary.bounds;
}

export function compassBounds(area: Rect, width: number, height: number): Rect & { zoom: number } {
  const zoom = zoomFor(area.height);
  const w = Math.round(width * zoom);
  return { x: area.x + Math.round((area.width - w) / 2), y: area.y + 6, width: w, height: Math.round(height * zoom), zoom };
}
