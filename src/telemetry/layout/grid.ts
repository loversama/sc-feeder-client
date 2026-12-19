/**
 * Layout maths for the Telemetry page (pure, unit-tested). A layout is a list of boxes on a column grid.
 * The page always stretches the rows to fill the window; only when they would get too low does it scroll.
 */

export type LayoutItem = { id: string; x: number; y: number; w: number; h: number };
export type SizeClass = 'narrow' | 'small' | 'medium' | 'large' | 'ultra';

/** `from`: smallest page width (px) of the class. `minRow`: rows never get lower than this. */
export const SIZES: Record<SizeClass, { from: number; cols: number; minRow: number; label: string }> = {
  narrow: { from: 0, cols: 12, minRow: 27, label: 'Narrow' },
  small: { from: 640, cols: 24, minRow: 26, label: 'Small' },
  medium: { from: 1100, cols: 24, minRow: 23, label: 'Medium' },
  large: { from: 1900, cols: 32, minRow: 25, label: 'Large' },
  ultra: { from: 2600, cols: 48, minRow: 25, label: 'Ultrawide' },
};
export const SIZE_ORDER = Object.keys(SIZES) as SizeClass[];

export function sizeClass(width: number): SizeClass {
  let hit: SizeClass = 'narrow';
  for (const s of SIZE_ORDER) if (width >= SIZES[s].from) hit = s;
  return hit;
}

/**
 * A layout drawn as text: one letter per widget, one character = 2 columns, one line = 2 rows, `.` = empty.
 * Throws when a letter's cells are not one rectangle, so a typo cannot ship.
 */
export function parseLayout(lines: string[], legend: Record<string, string>): LayoutItem[] {
  const boxes = new Map<string, { x0: number; y0: number; x1: number; y1: number; n: number }>();
  lines.forEach((line, y) =>
    [...line].forEach((ch, x) => {
      if (ch === '.') return;
      const b = boxes.get(ch) ?? { x0: x, y0: y, x1: x, y1: y, n: 0 };
      boxes.set(ch, { x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y), n: b.n + 1 });
    }),
  );
  return [...boxes].map(([ch, b]) => {
    const w = b.x1 - b.x0 + 1;
    const h = b.y1 - b.y0 + 1;
    if (!legend[ch]) throw new Error(`layout: unknown letter ${ch}`);
    if (w * h !== b.n) throw new Error(`layout: ${ch} is not a rectangle`);
    return { id: legend[ch], x: b.x0 * 2, y: b.y0 * 2, w: w * 2, h: h * 2 };
  });
}

/**
 * Big monitors sit further away: the whole page is drawn larger there instead of leaving small text in
 * big boxes. 1 below 1440p.
 */
export function pageScale(width: number, height: number): number {
  if (width < 2100 || height < 1150) return 1;
  return width >= 3800 && height >= 1900 ? 1.6 : 1.2;
}

export const rowCount = (items: LayoutItem[]) => items.reduce((m, i) => Math.max(m, i.y + i.h), 0);

/** Row height that makes `rows` rows fill `height`, never below `minRow`. */
export function rowHeight(rows: number, height: number, gap: number, minRow: number): number {
  if (!rows) return minRow;
  return Math.max(minRow, (height - gap * (rows - 1)) / rows);
}
