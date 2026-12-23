/**
 * Layout maths for the Telemetry page (pure, unit-tested). A layout is a list of boxes on a column grid.
 * The page always stretches the rows to fill the window; only when they would get too low does it scroll.
 */

export type LayoutItem = { id: string; x: number; y: number; w: number; h: number };
export type SizeClass = 'narrow' | 'small' | 'medium' | 'large' | 'ultra' | 'tall' | 'tower';

/** `from`: smallest width (px) of the class; `tall` and `tower` are the portrait shapes. `minRow`: rows never get lower than this. */
export const SIZES: Record<SizeClass, { from: number; cols: number; minRow: number; label: string }> = {
  narrow: { from: 0, cols: 12, minRow: 27, label: 'Narrow' },
  small: { from: 640, cols: 24, minRow: 22, label: 'Small' },
  medium: { from: 1100, cols: 24, minRow: 23, label: 'Medium' },
  large: { from: 1700, cols: 32, minRow: 25, label: 'Large' },
  ultra: { from: 2600, cols: 48, minRow: 25, label: 'Ultrawide' },
  tall: { from: 600, cols: 24, minRow: 22, label: 'Portrait' },
  tower: { from: 900, cols: 24, minRow: 26, label: 'Tall portrait' },
};
export const SIZE_ORDER = Object.keys(SIZES) as SizeClass[];

/** Clearly taller than wide. A near-square window is read left to right like any other. */
export const isPortrait = (width: number, height: number) => height > width * 1.15;

/** The layout for a box: its shape first, then its width. */
export function sizeClass(width: number, height = 0): SizeClass {
  if (width >= SIZES.tall.from && isPortrait(width, height)) return width >= SIZES.tower.from && height >= 1300 ? 'tower' : 'tall';
  let hit: SizeClass = 'narrow';
  for (const s of ['narrow', 'small', 'medium', 'large', 'ultra'] as const) if (width >= SIZES[s].from) hit = s;
  return hit;
}

/**
 * Widgets with nothing in them give up their room: one that has rows to itself shrinks to `rows`, and what is
 * below moves up. The rest then stretches over the height that came free.
 */
export function shrinkEmpty(items: LayoutItem[], empty: ReadonlySet<string>, cols: number, rows = 2): LayoutItem[] {
  let out = items;
  for (const e of items.filter((i) => empty.has(i.id) && i.w === cols && i.h > rows)) {
    const cut = e.h - rows;
    out = out.map((i) => (i.id === e.id ? { ...i, h: rows } : i.y >= e.y + e.h ? { ...i, y: i.y - cut } : i));
  }
  return out;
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
  // Portrait: every size from 1080 up shows the same picture, only larger.
  if (isPortrait(width, height)) return width < 1300 ? 1 : Math.round((width / 1200) * 20) / 20;
  if (width < 2100 || height < 1150) return 1;
  return width >= 3800 && height >= 1900 ? 1.6 : 1.2;
}

export const rowCount = (items: LayoutItem[]) => items.reduce((m, i) => Math.max(m, i.y + i.h), 0);

/**
 * The gap between rows and the lowest a row may be. A panel that has the whole page to itself (Org, Party, Cams) is
 * exactly as high as the page, however small: it scrolls inside, and a line in its middle ("Sign in to see ...")
 * stays on screen. Gaps inside one panel would add up to more than a small window has.
 */
export const rowRules = (panels: number, gap: number, minRow: number) => (panels === 1 ? { gap: 0, minRow: 0 } : { gap, minRow });

/**
 * The height there is to fill, from the box's exact height. A little is held back: under the page's zoom every row
 * and gap is snapped to the screen's grid, and a rounded-up height alone put a scrollbar on a page that fits.
 */
export const roomFor = (boxHeight: number) => Math.max(0, Math.floor(boxHeight - 0.5));

/**
 * Row height that makes `rows` rows fill `height`, never below `minRow`. A page that misses fitting by less than a
 * pixel a row gets rows that much lower, rather than a scrollbar.
 */
export function rowHeight(rows: number, height: number, gap: number, minRow: number): number {
  if (!rows) return minRow;
  const fit = (height - gap * (rows - 1)) / rows;
  return fit >= minRow - 1 ? fit : minRow;
}
