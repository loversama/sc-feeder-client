/**
 * Your own On foot page once the log has named your gear: vitals | figure | gear list, with location and contract
 * (or else the last events) under the vitals. Drawn as text like the other layouts (views.ts). What is not known is left out, and the column
 * it was in ends early: nothing is stretched into its place.
 */
import { parseLayout, SIZES, type LayoutItem, type SizeClass } from './grid';

const LEGEND = { V: 'footvitals', L: 'location', K: 'contract', M: 'figure', I: 'gear', Y: 'lastship' };

const r = (line: string, n: number) => Array<string>(n).fill(line);
/** `ship` = there is a ship you left: it stands under the location, and the vitals give it some of their height. */
const beside = (v: number, m: number, i: number, ship: boolean) => {
  const line = (c: string) => c.repeat(v) + 'M'.repeat(m) + 'I'.repeat(i);
  return [...r(line('V'), ship ? 3 : 4), ...r(line('L'), 2), ...r(line('Y'), ship ? 3 : 0), ...r(line('K'), 2)];
};
const maps = (ship: boolean): Record<SizeClass, string[]> => {
  const portrait = [...r('VVVVVVLLLLLL', 2), ...r('VVVVVVKKKKKK', 2), ...r('YYYYYYYYYYYY', ship ? 3 : 0), ...r('MMMMMMMIIIII', 9)];
  return {
    // one column: what you wear comes before where you are, and the vitals get less height so their rings stay small
    narrow: [...r('MMMMMM', 9), ...r('VVVVVV', 3), ...r('IIIIII', 8), ...r('LLLLLL', 2), ...r('YYYYYY', ship ? 3 : 0), ...r('KKKKKK', 2)],
    small: beside(4, 4, 4, ship),
    medium: beside(3, 6, 3, ship),
    large: beside(5, 6, 5, ship),
    ultra: beside(7, 10, 7, ship),
    tall: portrait,
    tower: portrait,
  };
};

/** What there is to show. No figure = no models: the list takes its room. */
export type FootKnown = { vitals: boolean; location: boolean; contract: boolean; events: boolean; figure: boolean; lastship?: boolean };

export function footLayout(size: SizeClass, known: FootKnown): LayoutItem[] {
  let items = parseLayout(maps(!!known.lastship)[size], LEGEND);
  const figure = items.find((i) => i.id === 'figure')!;
  // No models, side by side: the panels on the left take the figure's room and the list keeps its width.
  // With nothing on the left the list stands in the middle. In the upright shapes the list takes the whole row.
  const columns = size !== 'narrow' && size !== 'tall' && size !== 'tower';
  const list = items.find((i) => i.id === 'gear')!;
  if (!known.figure && columns) {
    for (const i of items) if (i.x < figure.x) i.w += figure.w;
  } else if (!known.figure && size !== 'narrow') {
    list.w = Math.max(figure.x + figure.w, list.x + list.w) - Math.min(figure.x, list.x);
    list.x = Math.min(figure.x, list.x);
  }
  // no contract: the last events stand where it would
  if (!known.contract && known.events) items = items.map((i) => (i.id === 'contract' ? { ...i, id: 'timeline' } : i));
  items = items.filter((i) => known[(i.id === 'footvitals' ? 'vitals' : i.id) as keyof FootKnown] !== false);
  // Nothing at all to the left of the figure (no telemetry): it takes that room.
  const first = items.find((i) => i.id === (known.figure ? 'figure' : 'gear'))!;
  if (!items.some((i) => i !== first && i.x < first.x && i.y < first.y + first.h && i.y + i.h > first.y)) {
    if (known.figure || !columns) {
      first.w += first.x;
      first.x = 0;
    } else first.x = Math.floor((SIZES[size].cols - first.w) / 2);
  }
  // rows nothing stands in any more
  const rows = items.reduce((m, i) => Math.max(m, i.y + i.h), 0);
  const used = Array.from({ length: rows }, (_, y) => items.some((i) => y >= i.y && y < i.y + i.h));
  return items.map((i) => ({ ...i, y: used.slice(0, i.y).filter(Boolean).length, w: Math.min(i.w, SIZES[size].cols) }));
}
