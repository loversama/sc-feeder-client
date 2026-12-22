/**
 * Your own On foot page once the log has named your gear: vitals | figure | gear list, with location and contract
 * (or else the last events) under the vitals. Drawn as text like the other layouts (views.ts). What is not known is left out, and the column
 * it was in ends early: nothing is stretched into its place.
 */
import { parseLayout, SIZES, type LayoutItem, type SizeClass } from './grid';

const LEGEND = { V: 'footvitals', L: 'location', K: 'contract', M: 'figure', I: 'gear' };

const r = (line: string, n: number) => Array<string>(n).fill(line);
const beside = (v: number, m: number, i: number) => {
  const line = (c: string) => c.repeat(v) + 'M'.repeat(m) + 'I'.repeat(i);
  return [...r(line('V'), 4), ...r(line('L'), 2), ...r(line('K'), 2)];
};
const portrait = [...r('VVVVVVLLLLLL', 2), ...r('VVVVVVKKKKKK', 2), ...r('MMMMMMMIIIII', 9)];
const MAPS: Record<SizeClass, string[]> = {
  // one column: what you wear comes before where you are, and the vitals get less height so their rings stay small
  narrow: [...r('MMMMMM', 9), ...r('VVVVVV', 3), ...r('IIIIII', 8), ...r('LLLLLL', 2), ...r('KKKKKK', 2)],
  small: beside(4, 4, 4),
  medium: beside(3, 6, 3),
  large: beside(5, 6, 5),
  ultra: beside(7, 10, 7),
  tall: portrait,
  tower: portrait,
};

/** What there is to show. No figure = no models: the list takes its room. */
export type FootKnown = { vitals: boolean; location: boolean; contract: boolean; events: boolean; figure: boolean };

export function footLayout(size: SizeClass, known: FootKnown): LayoutItem[] {
  let items = parseLayout(MAPS[size], LEGEND);
  const figure = items.find((i) => i.id === 'figure')!;
  // In one column there is nothing to take over: the figure's rows just close up.
  if (!known.figure && size !== 'narrow') {
    const list = items.find((i) => i.id === 'gear')!;
    const x = Math.min(figure.x, list.x);
    const y = Math.min(figure.y, list.y);
    list.w = Math.max(figure.x + figure.w, list.x + list.w) - x;
    list.h = Math.max(figure.y + figure.h, list.y + list.h) - y;
    Object.assign(list, { x, y });
  }
  // no contract: the last events stand where it would
  if (!known.contract && known.events) items = items.map((i) => (i.id === 'contract' ? { ...i, id: 'timeline' } : i));
  items = items.filter((i) => known[(i.id === 'footvitals' ? 'vitals' : i.id) as keyof FootKnown] !== false);
  // Nothing at all to the left of the figure (no telemetry): it takes that room.
  const first = items.find((i) => i.id === (known.figure ? 'figure' : 'gear'))!;
  if (!items.some((i) => i !== first && i.x < first.x && i.y < first.y + first.h && i.y + i.h > first.y)) {
    first.w += first.x;
    first.x = 0;
  }
  // rows nothing stands in any more
  const rows = items.reduce((m, i) => Math.max(m, i.y + i.h), 0);
  const used = Array.from({ length: rows }, (_, y) => items.some((i) => y >= i.y && y < i.y + i.h));
  return items.map((i) => ({ ...i, y: used.slice(0, i.y).filter(Boolean).length, w: Math.min(i.w, SIZES[size].cols) }));
}
