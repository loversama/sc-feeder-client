/**
 * The On foot page (DESIGN-0332 section 5), for your own and for another player's. Columns of panels, each with its
 * share of the lines. The lines of one that has nothing to show go to the last ship, else to a list or the figure;
 * the location never grows and the vitals only a little. A column with nothing in it gives its width to the others.
 * Somebody who shares little has a page of their own: see `little`.
 * Before the log has named any gear there are two columns, so that no list is left to fill one by itself. A wide
 * window has its own four columns, see `four`.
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
};

type Panel = [id: string, lines: number];
/** Side by side: [width in characters, panels]. `under` = two halves below the columns, this many lines. */
type Plan = { columns: Array<[number, Panel[]]>; under?: { lines: number; ids: string[] } };

const vitals: Panel = ['footvitals', 3];

/** Three columns: what you are, the figure, what you carry. Widths in characters (2 columns each). */
const three = (a: number, b: number, c: number, known: FootKnown): Plan => {
  // without a last ship the trends take its place, and the figure grows into their rows
  const up = !known.lastship && known.trends;
  const second: Panel = up ? ['foottrends', 2] : ['lastship', 2];
  const own: Panel[] = [vitals, ['location', 2], second, ['environment', 1], ['status', 1]];
  // no gear known: what is left of the other two is one wide column, the trends at their usual height
  if (!known.gear) return { columns: [[a, own], [b + c, up ? [['timeline', 8], ['contract', 1]] : [['timeline', 6], ['foottrends', 2], ['contract', 1]]]] };
  const middle: Panel[] = known.figure
    ? [['figure', up ? 8 : 6], ...(up ? [] : ([['foottrends', 2]] as Panel[])), ['contract', 1]]
    : // without a figure the timeline takes its place, and the trends go under the gear
      [['timeline', 8], ['contract', 1]];
  const right: Panel[] = known.figure ? [['gear', 5], ['timeline', 4]] : [['gear', 5], ...(up ? ([['timeline', 4]] as Panel[]) : ([['foottrends', 4]] as Panel[]))];
  if (!known.figure && up) return { columns: [[a, own], [b, middle], [c, [['gear', 9]]]] };
  return { columns: [[a, own], [b, middle], [c, right]] };
};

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

/** The widths from which the page has four columns. */
const WIDE = (size: SizeClass) => size === 'large' || size === 'ultra';
/** Lines of a wide page: as few as the left column needs with everything known, so that it fits a low window. */
const WIDE_LINES = 8;

/**
 * A wide window: you and your ship | the figure | the gear | the timeline, all as wide as each other, so the figure is
 * never wider than one column. What would make the left column too high stands under the timeline.
 */
const four = (known: FootKnown): Plan => {
  const here = (panels: Panel[]) => panels.filter(([id]) => id === 'footvitals' || id === 'timeline' || known[(id === 'foottrends' ? 'trends' : id) as keyof FootKnown]);
  const count = (panels: Panel[]) => panels.reduce((n, x) => n + x[1], 0);
  const you = here([['footvitals', 3], ['location', 2], ['lastship', 2], ['environment', 1]]);
  const under = here([['foottrends', 2], ['contract', 1], ['status', 1]]);
  const centre = [here([['figure', WIDE_LINES]]), here([['gear', WIDE_LINES]])];
  const even = (columns: Panel[][]): Plan => ({ columns: columns.map((c): [number, Panel[]] => [1, c]) });
  // nothing of yours to fill a column with but the vitals: the timeline stands under them, and there are three columns
  const room = WIDE_LINES - count(you) - count(under);
  if (!known.location && !known.lastship && room > 0) return even([[...you, ['timeline', room], ...under], ...centre]);
  // what is over goes to the panels that can use it, never past their most
  for (const [id, most] of [['footvitals', 5], ['lastship', SHIP_MOST], ['location', 3]] as Panel[]) {
    const panel = you.find((x) => x[0] === id);
    if (panel) panel[1] += Math.max(0, Math.min(most - panel[1], WIDE_LINES - count(you)));
  }
  return even([you, ...centre, [['timeline', WIDE_LINES - count(under)], ...under]]);
};

const plan = (size: SizeClass, known: FootKnown): Plan => (size === 'medium' ? three(4, 4, 4, known) : size === 'narrow' ? narrow(known) : halves(known));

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
  const [first, second, third] = p.columns.map((c) => c[0]);
  if (p.under) {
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
  // with the place above it the last ship is two lines: one more and the page scrolls at 768 high
  const head: Panel[] = [['footvitals', 4], ...location, ...extra.map(([id, lines]): Panel => [id, location.length ? 2 : lines])];
  const T = Math.max(9, count(head) + (known.trends ? (known.gear ? 2 : 5) : 3));
  let left: Panel[];
  if (known.trends && known.gear) {
    // what is over: the last ship up to its most, then the graphs
    const ship = head.find((x) => x[0] === 'lastship');
    if (ship) ship[1] += Math.min(SHIP_MOST - ship[1], T - count(head) - 2);
    left = [...head, ...trends(T - count(head))];
  } else left = [...head, ['timeline', T - count(head) - count(trends(2))], ...trends(2)];
  if (!known.gear) return { columns: [[first, left], [second + (third ?? 0), [['figure', T]]]] };
  const right: Panel[] = known.trends ? [['gear', T - 3], ['timeline', 3]] : [['gear', T]];
  return { columns: [[first, left], [second, [['figure', T]]], [third, right]] };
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
  if (!known.gear && known.trends && !top.some((x) => x[0] === 'foottrends')) return { columns: [[first[0], [...top, ['timeline', rest - 2], ['foottrends', 2]]]], under: p.under && { lines: p.under.lines, ids: [] } };
  return {
    columns: [[first[0], [...top, ['timeline', rest]]], ...p.columns.slice(1).map(([w, panels]) => [w, panels.filter((x) => x[0] !== 'timeline')] as [number, Panel[]])],
    under: p.under && { lines: p.under.lines, ids: ['foottrends'] },
  };
}

export function footLayout(size: SizeClass, facts: FootKnown): LayoutItem[] {
  // without gear a figure (the grey shape) stands only on the page of somebody who shares little
  const known = facts.gear || sparse(facts) ? facts : { ...facts, figure: false };
  const has = (id: string) => (id === 'footvitals' || id === 'timeline' ? true : id === 'foottrends' ? known.trends : known[id as keyof FootKnown]);
  const { columns, under } = WIDE(size) ? four(known) : filled(size, known, plan(size, known));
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
