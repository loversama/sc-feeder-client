/**
 * The Crew page in a low window that never scrolls (plans/low-windows-0400.md section 4), from 960 wide. Below 600 of
 * room: Ship, Flight above the warning lights, the crew, and from 1480 wide also the location above the timeline; with
 * a vitals strip from 510. From 600 everything, every panel at least as high as it takes to be whole; from 900 the page
 * is the drawn one, which is only whole from there.
 */
import { column, type Box } from './pilot';
import type { Fitted, FootRoom } from './on-foot';

const GAP = 8;
const FOUR = 1480;
const WIDE = 1700;
/** A step changes only this far past its border, so nothing flickers while a window is dragged. */
const PLAY = 12;
/** The heights the steps start at: the panels, with the vitals strip, everything, the drawn page. */
const FROM = [0, 510, 600, 900];

export const crewStep = (height: number, before = -1): number => {
  const at = (h: number) => FROM.reduce((s, from, i) => (h >= from ? i : s), 0);
  const step = at(height);
  if (before < 0 || step === before) return step;
  return step > before ? Math.max(before, at(height - PLAY)) : Math.min(before, at(height + PLAY));
};

/** Steps 0 to 2; `has` are the panels this page can show at all. */
export function crewFit(room: FootRoom, step: number, has: ReadonlySet<string>): Fitted {
  const height = Math.floor(room.h);
  const main = step >= 1 ? height - 80 - GAP : height;
  // the warning lights: two rows, lower in one, and in a very low window the flight panel needs their room
  const lamps = main >= 414 ? 116 : 76;
  const all = step >= 2;
  const count = room.w >= (all ? WIDE : FOUR) ? 4 : 3;
  const high = room.w / count < 440 ? 124 : 100;
  const location: Box = ['location', high, high, 0];
  const warn: Box = ['systems', lamps, lamps, 0];
  const ship: Box = ['ship', 240, 0, 1];
  const flight: Box = ['flight', Math.min(290, main - lamps - GAP), 0, 1];
  const crew: Box = ['crew', 200, 0, 1];
  const timeline: Box = ['timeline', 140, 0, 1];
  let columns: Box[][];
  if (!all) {
    columns = [[ship], [flight, ...(main >= 300 ? [warn] : [])], [crew]];
    if (count === 4) columns.push([...(main >= 360 ? [location] : []), timeline]);
  } else {
    columns = count === 4 ? [[ship, warn], [flight, location], [crew], [timeline]] : [[ship, warn, location], [flight, crew], [timeline]];
  }
  const items: Fitted['items'] = [];
  columns.forEach((all, x) => {
    const kept = all.filter((b) => has.has(b[0]));
    let y = 0;
    column(kept, main).forEach((h, i) => {
      items.push({ id: kept[i][0], x, y, w: 1, h });
      y += h + GAP;
    });
  });
  if (step >= 1) {
    // the bottom line: the vitals, and beside them, when everything stands, the contract and the fuel
    const line = ['vitals', ...(all ? ['contract', 'quantum', 'fuel'] : [])].filter((id) => has.has(id));
    let x = 0;
    line.forEach((id, i) => {
      const w = i === line.length - 1 ? columns.length - x : i === 0 ? columns.length - line.length + 1 : 1;
      items.push({ id, x, y: height - 80, w, h: 80 });
      x += w;
    });
  }
  return { items, cols: columns.length };
}
