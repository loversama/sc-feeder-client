/**
 * The On foot page (DESIGN-0332 section 5), for your own and for another player's. A wide window has columns of
 * panels measured in pixels and never scrolls: see `footFit`. Smaller and upright ones have columns of panels, each with its
 * share of the lines. The lines of one that has nothing to show go to the last ship, else to a list or the figure;
 * the location never grows and the vitals only a little. A column with nothing in it gives its width to the others.
 * Somebody who shares little has a page of their own: see `little`.
 * Before the log has named any gear there are two columns, so that no list is left to fill one by itself.
 */
import { SIZES, type LayoutItem, type SizeClass } from './grid';

/** What there is to show. Vitals and the timeline are always there. */
export type FootKnown = {
  figure: boolean;
  gear: boolean;
  lastship: boolean;
  location: boolean;
  contract: boolean;
  status: boolean;
  environment: boolean;
  trends: boolean;
  /** No contract is tracked: the panel is there only on the complete page. */
  contractEmpty?: boolean;
  /** px of the window that the events line and the Down banner take from the page just now; as with a signal when not said. */
  taken?: number;
  /** The page's zoom; 1 when not said. */
  zoom?: number;
};

type Panel = [id: string, lines: number];
/** Side by side: [width in characters, panels]. `under` = two halves below the columns, this many lines. */
type Plan = { columns: Array<[number, Panel[]]>; under?: { lines: number; ids: string[] } };

const vitals: Panel = ['footvitals', 3];

/** Two halves, for a small window and the upright shapes. */
const halves = (known: FootKnown): Plan => ({
  columns: [
    [6, [['footvitals', 5], ['location', 2], ['lastship', 3], ['environment', 2], ['contract', 2], ['status', 2]]],
    // without a last ship the list beside it is as much shorter
    [6, [known.figure ? ['figure', 7] : ['timeline', 7], ['gear', known.lastship ? 9 : 6]]],
  ],
  under: { lines: 3, ids: known.figure ? ['timeline', 'foottrends'] : ['foottrends'] },
});

/** One column, scrolled: the vitals stand in the first screen. */
const narrow = (known: FootKnown): Plan => {
  const rest: Panel[] = [['location', 3], ['lastship', 3], ['environment', 2], ['contract', 2], ['status', 2]];
  const panels: Panel[] = known.figure
    ? [vitals, ['figure', 8], ['gear', 9], ...rest, ['timeline', 5], ['foottrends', 3]]
    : [vitals, ['timeline', 5], ['gear', 9], ...rest, ['foottrends', 3]];
  panels[0] = ['footvitals', 5];
  return { columns: [[6, panels]] };
};

const plan = (size: SizeClass, known: FootKnown): Plan => (size === 'narrow' ? narrow(known) : halves(known));

/** Who takes the lines of a missing panel, first the last ship, then the lists. */
const TAKERS = ['lastship', 'timeline', 'gear', 'figure', 'foottrends'];
/** The most lines the last ship can use; the figure or the gear takes what is over. */
const SHIP_MOST = 4;

/** At most one of these: the page of somebody who shares little. */
const UNDER = ['lastship', 'environment', 'status', 'contract'] as const;
const sparse = (known: FootKnown) => UNDER.filter((id) => known[id]).length <= 1;

/**
 * Somebody who shares little, with a figure (with gear not known it is the grey shape): no panel gets more lines than
 * it can use, and what is over goes to the figure.
 */
function little(known: FootKnown, p: Plan): Plan {
  const count = (panels: Panel[]) => panels.reduce((n, x) => n + x[1], 0);
  const extra: Panel[] = UNDER.filter((id) => known[id]).map((id) => [id, id === 'lastship' ? 3 : 2]);
  const location: Panel[] = known.location ? [['location', 2]] : [];
  const trends = (lines: number): Panel[] => (known.trends ? [['foottrends', lines]] : []);
  const [first, second] = p.columns.map((c) => c[0]);
  const head: Panel[] = [['footvitals', 5], ...location, ...extra];
  if (known.gear) {
    // the trends go where there is more room to spare: under the gear, unless the ship or the place already stand there
    const spare = !location.length && !extra.length;
    const left: Panel[] = [...head, ['gear', 9], ...(spare ? trends(3) : [])];
    const tr = spare ? [] : trends(3);
    // an empty list does not grow with the column beside it
    const timeline = Math.min(5, count(left) - 8 - count(tr));
    return { columns: [[first, left], [second, [['figure', count(left) - timeline - count(tr)], ['timeline', timeline], ...tr]]] };
  }
  const T = Math.max(12, count(head) + count(trends(3)) + 3);
  return { columns: [[first, [...head, ...trends(3), ['timeline', T - count(head) - count(trends(3))]]], [second, [['figure', T]]]] };
}

/**
 * Of another player there can be next to nothing under the vitals: then their timeline stands there, and the
 * column they would share it with keeps the gear.
 */
function filled(size: SizeClass, known: FootKnown, p: Plan): Plan {
  // one column scrolls
  if (size === 'narrow' || !sparse(known)) return p;
  if (known.figure) return little(known, p);
  if (UNDER.some((id) => known[id])) return p;
  // without a figure: the timeline moves under the vitals, from wherever it stands
  const first = p.columns[0];
  const lines = p.columns[0][1].reduce((n, panel) => n + panel[1], 0);
  // what had already moved into this column stays in it
  const top: Panel[] = [['footvitals', p.under ? 4 : 3], ...(known.location ? ([['location', 2]] as Panel[]) : []), ...first[1].filter((x) => x[0] === 'foottrends')];
  const rest = lines - top.reduce((n, panel) => n + panel[1], 0);
  // no gear either: one column, the trends under the timeline and as high as usual
  if (!known.gear && known.trends && !top.some((x) => x[0] === 'foottrends')) return { columns: [[first[0], [...top, ['timeline', rest - 2], ['foottrends', 2]]]], under: { lines: p.under!.lines, ids: [] } };
  return {
    columns: [[first[0], [...top, ['timeline', rest]]], ...p.columns.slice(1).map(([w, panels]) => [w, panels.filter((x) => x[0] !== 'timeline')] as [number, Panel[]])],
    under: p.under && { lines: p.under.lines, ids: ['foottrends'] },
  };
}

export function footLayout(size: SizeClass, facts: FootKnown): LayoutItem[] {
  // without gear a figure (the grey shape) stands only on the page of somebody who shares little
  const known = facts.gear || sparse(facts) ? facts : { ...facts, figure: false };
  const has = (id: string) => (id === 'footvitals' || id === 'timeline' ? true : id === 'foottrends' ? known.trends : known[id as keyof FootKnown]);
  const { columns, under } = filled(size, known, plan(size, known));
  const cols = SIZES[size].cols;
  let shown = columns
    .map(([w, panels]) => {
      const kept: Panel[] = panels.filter(([id]) => has(id)).map(([id, lines]) => [id, lines]);
      let owed = panels.reduce((n, [id, lines]) => n + (has(id) ? 0 : lines), 0);
      // a narrow window scrolls: what is missing is simply not there
      if (size === 'narrow') owed = 0;
      if (owed && kept.length) {
        const taker = TAKERS.map((id) => kept.find((p) => p[0] === id)).find((p) => p);
        if (taker?.[0] === 'lastship') {
          const give = Math.min(owed, Math.max(0, SHIP_MOST - taker[1]));
          taker[1] += give;
          const next = ['figure', 'gear', 'timeline', 'foottrends'].map((id) => kept.find((p) => p[0] === id)).find((p) => p) ?? taker;
          next[1] += owed - give;
        } else if (taker) taker[1] += owed;
        else {
          const own = kept.find((p) => p[0] === 'footvitals');
          const more = own ? Math.min(owed, Math.max(0, 6 - own[1])) : 0;
          if (own) own[1] += more;
          kept[kept.length - 1][1] += owed - more;
        }
      }
      return { w: w * 2, kept };
    })
    .filter((c) => c.kept.length);
  const total = shown.reduce((s, c) => Math.max(s, c.kept.reduce((n, p) => n + p[1], 0)), 0);
  // widths of the columns that are left, filling the row
  const width = shown.reduce((s, c) => s + c.w, 0);
  let x = 0;
  const items: LayoutItem[] = [];
  shown.forEach((c, i) => {
    const w = i === shown.length - 1 ? cols - x : Math.round((c.w / width) * cols);
    let y = 0;
    for (const [id, lines] of c.kept) {
      items.push({ id, x, y: y * 2, w, h: lines * 2 });
      y += lines;
    }
    // a column that lost lines at both ends still ends with the others
    const last = items[items.length - 1];
    last.h = total * 2 - last.y;
    x += w;
  });
  const below = under?.ids.filter(has) ?? [];
  below.forEach((id, i) => items.push({ id, x: (i * cols) / below.length, y: total * 2, w: cols / below.length, h: under!.lines * 2 }));
  return items;
}

/** The space for the panels, CSS px. */
export type FootRoom = { w: number; h: number };
/** Boxes in pixels down, on `cols` columns that are all as wide as each other; with `widths` (px) each has its own. */
export type Fitted = { items: LayoutItem[]; cols: number; widths?: number[]; figure?: number };

/**
 * From this size on the columns have their own widths: see `footLarge`. `h` is the room with a signal; what the events
 * line takes (`EVENTS_LINE`) is counted back in, so that a window has the same arrangement with and without one.
 */
export const LARGE = { w: 1480, h: 860 };
export const EVENTS_LINE = 36;
/** From this width the timeline has a column of its own beside the gear. */
const ULTRA = 2200;
/** The most each of these can use on the large page, px. The figure, the gear and the timeline take what is over. */
export const USES: Record<string, number> = { footvitals: 300, location: 150, lastship: 200, environment: 90, status: 90, foottrends: 130, contract: 120 };
const FILLERS = ['figure', 'gear', 'timeline'];
/**
 * The figure on the large page: the most its box is high on the screen (it is drawn about 0.9 of that), its width to
 * that height with a hand out (the widest it stands; measured), the air beside it, and the panel's head.
 */
const FIGURE_MOST = 1100, FIGURE_WIDE = 0.432, FIGURE_AIR = 60, HEAD = 31;
/** The narrowest its column can be with the title and the body switch whole, and the widest a gear list reads well. */
const FIGURE_LEAST = 430, GEAR_MOST = 900;

/** The windows in which the page never scrolls: from 960 wide at any height, from 640 when it is low and wide. */
export const fitsRoom = (size: SizeClass, room: FootRoom): boolean =>
  size !== 'narrow' && size !== 'tall' && size !== 'tower' && (room.w >= 960 || (room.w >= 640 && room.h < room.w * 0.75));

const GAP = 8;
/** Heights of a panel, px: the least it is whole with, what it is happy with, and the most it can use. */
const BOXES: Record<string, [least: number, want: number, most: number]> = {
  footvitals: [156, 200, 330],
  location: [100, 100, 200],
  lastship: [150, 165, 260],
  environment: [80, 80, 120],
  status: [80, 80, 120],
  foottrends: [100, 100, 100],
  contract: [80, 80, 160],
  timeline: [140, 200, Infinity],
  gear: [390, 520, Infinity],
  figure: [0, 0, Infinity],
};
/** Under this width of a column the Location's cells stand under its name, which takes more height. */
const NARROW_COLUMN = 440, NARROW_LOCATION = 124;
const leastOf = (id: string, column: number) => (id === 'location' && column < NARROW_COLUMN ? NARROW_LOCATION : BOXES[id][0]);
const least = (ids: string[], column: number) => ids.reduce((n, id) => n + leastOf(id, column), 0) + GAP * Math.max(0, ids.length - 1);

/** The heights of one column, which is filled to the last pixel. With `most`, only a filler takes what nobody can use. */
function stack(ids: string[], height: number, column: number, most?: Record<string, number>): number[] {
  const out = ids.map((id) => leastOf(id, column));
  let spare = height - least(ids, column);
  const give = (i: number, up: number) => {
    const n = Math.max(0, Math.min(spare, up - out[i]));
    out[i] += n;
    spare -= n;
    return n;
  };
  const top = (id: string) => (most ? most[id] ?? Infinity : BOXES[id][2]);
  ids.forEach((id, i) => give(i, Math.max(out[i], Math.min(top(id), BOXES[id][1]))));
  // then in equal steps, until each has its most
  for (let moved = 1; spare > 0 && moved; ) {
    const step = Math.max(1, Math.floor(spare / ids.length));
    moved = ids.reduce((n, id, i) => n + give(i, Math.min(top(id), out[i] + step)), 0);
  }
  const rest = most ? ids.findIndex((id) => FILLERS.includes(id)) : out.length - 1;
  if (rest >= 0) out[rest] += spare;
  return out.map((h) => Math.max(0, h));
}

/** Columns of panels from left to right, each filled from the top. */
function columnsOf(columns: string[][], height: number, widths: number[], most?: Record<string, number>): LayoutItem[] {
  return columns.flatMap((ids, x) => {
    let y = 0;
    return stack(ids, height, widths[x], most).map((h, i) => {
      const item = { id: ids[i], x, y, w: 1, h };
      y += h + GAP;
      return item;
    });
  });
}

/**
 * A wide and high window: small panels with the timeline under them | the figure, in a column little wider than
 * itself | the gear, with large pictures, over trends and contract. Very wide, the timeline has a fourth column, the
 * contract under it, and the trends stand with the small panels.
 * No panel is higher than it can use, and which column a panel is in does not depend on the signal.
 */
function footLarge(width: number, height: number, known: FootKnown): Fitted {
  const has = (id: string) => (id === 'footvitals' || id === 'timeline' ? true : id === 'foottrends' ? known.trends : !!known[id as keyof FootKnown]);
  const small = ['footvitals', 'location', 'lastship', 'environment', 'status'].filter(has);
  const under = ['foottrends', 'contract'].filter(has);
  const figure = known.figure ? [['figure']] : [];
  let columns: string[][];
  if (known.gear && width >= ULTRA && known.location && (known.lastship || known.status)) columns = [[...small, ...under.filter((id) => id === 'foottrends')], ...figure, ['gear'], ['timeline', ...under.filter((id) => id === 'contract')]];
  else if (known.gear) columns = [[...small, 'timeline'], ...figure, ['gear', ...under]];
  // gear not known: the list has a column of its own only where the small panels fill half of theirs
  else if (!known.figure || small.reduce((n, id) => n + USES[id] + GAP, -GAP) >= height / 2) columns = [small, ...figure, ['timeline', ...under]];
  else columns = [[...small, 'timeline', ...under], ...figure];
  // the figure's box stops growing; where that leaves much of a very high page, the trends stand under the figure
  const box = Math.round(Math.min(height - HEAD, FIGURE_MOST / (known.zoom ?? 1)));
  if (known.figure && known.trends && height - HEAD - box >= 200) columns = columns.map((c) => (c[0] === 'figure' ? ['figure', 'foottrends'] : c.filter((id) => id !== 'foottrends')));

  const inner = width - GAP * (columns.length - 1);
  const between = (least: number, n: number, most: number) => Math.round(Math.max(least, Math.min(n, most)));
  // the figure's column goes by the figure's own width and no more: the same whatever it wears or holds
  const middle = between(FIGURE_LEAST, box * FIGURE_WIDE + FIGURE_AIR, inner * 0.4);
  let left = between(380, inner * (columns.length > 3 ? 0.2 : 0.29), 600);
  // what that frees is the gear's first; wider than it reads well, the column beside takes more
  if (columns.length === 3) left = Math.max(left, Math.min(600, inner - middle - GEAR_MOST));
  let widths = [left, inner - left];
  if (columns.length === 2 && known.figure) widths = [inner - middle, middle];
  else if (columns.length === 3) widths = [left, middle, inner - left - middle];
  else if (columns.length === 4) {
    const gear = Math.min(GEAR_MOST, Math.round((inner - left - middle) * 0.57));
    widths = [left, middle, gear, inner - left - middle - gear];
  }
  // the vitals have two forms: the high one only where the timeline under them still has lines enough
  const uses = columns[0].includes('timeline') && height < 1150 ? { ...USES, footvitals: 206 } : USES;
  return { items: columnsOf(columns, height, widths, uses), cols: columns.length, widths, figure: known.figure ? box : undefined };
}

/**
 * On foot in a window that never scrolls (plans/low-windows-0400.md): you | the figure | the gear | the timeline, from
 * 1480 wide, else the first three with the timeline under the gear. A panel is there whole or not at all, and the
 * figure always has a column to itself from top to bottom, so it is never wider than one and never cut off.
 * A window that is wide and high has another arrangement: `footLarge`.
 */
export function footFit(room: FootRoom, known: FootKnown): Fitted {
  const height = Math.floor(room.h);
  if (room.w >= LARGE.w && height + (known.taken ?? EVENTS_LINE) >= LARGE.h + EVENTS_LINE) return footLarge(Math.floor(room.w), height, known);
  const four = room.w >= 1480;
  const column = room.w / (four ? 4 : 3);
  const you = ['footvitals'];
  const side: string[] = [];
  // a panel with nothing in it is there only on the complete page
  const has = (id: string) => (id === 'timeline' ? true : id === 'foottrends' ? known.trends : !!known[id as keyof FootKnown]) && !(id === 'contract' && known.contractEmpty && height < 800);
  // once one does not fit, a less important one does not take its place: a higher window never takes a panel away
  const full = new Set<string[]>();
  const add = (to: string[], id: string) => {
    if (!has(id) || full.has(to)) return;
    if (least([...to, id], column) <= height) to.push(id);
    else full.add(to);
  };
  if (height >= 300) add(you, 'location');
  if (four) {
    side.push('timeline');
    if (height >= 500) {
      add(you, 'lastship');
      add(you, 'environment');
      add(side, 'foottrends');
      add(side, 'contract');
    }
    if (height >= 640) add(you, 'status');
    // neither a place nor a ship: no column stands half empty, the timeline and what goes with it move under the vitals
    if (!known.location && !known.lastship && least([...you, ...side], column) <= height) you.push(...side.splice(0));
  } else {
    if (known.gear) side.push('gear');
    add(you, 'lastship');
    add(side, 'timeline');
    add(you, 'environment');
    add(you, 'foottrends');
    add(side, 'contract');
    add(side, 'status');
    if (!side.length) add(side, 'timeline');
  }
  const columns = [you, known.figure ? ['figure'] : [], four && known.gear ? ['gear'] : [], side].filter((c) => c.length);
  return { items: columnsOf(columns, height, columns.map(() => column)), cols: columns.length };
}
