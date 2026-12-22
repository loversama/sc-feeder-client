/**
 * The On foot page (DESIGN-0332 section 5), for your own and for another player's. Columns of panels, each with its
 * share of the lines; one that has nothing to show gives its lines to the panel above it (or below, at the top), so
 * no layout can have a hole. A column with nothing in it gives its width to the others.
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
const three = (a: number, b: number, c: number, known: FootKnown): Plan => ({
  columns: [
    [a, [vitals, ['location', 2], ['lastship', 2], ['environment', 1], ['status', 1]]],
    // without a figure the timeline takes its place
    [b, known.figure ? [['figure', 6], ['foottrends', 2], ['contract', 1]] : [['timeline', 6], ['foottrends', 3]]],
    [c, known.figure ? [['gear', 5], ['timeline', 4]] : [['gear', 5], ['contract', 4]]],
  ],
});

/** Two halves, for a small window and the upright shapes. */
const halves = (known: FootKnown): Plan => ({
  columns: [
    [6, [['footvitals', 5], ['location', 2], ['lastship', 2], ['environment', 2], ['contract', 2], ['status', 2]]],
    [6, [known.figure ? ['figure', 7] : ['timeline', 7], ['gear', 8]]],
  ],
  under: { lines: 3, ids: known.figure ? ['timeline', 'foottrends'] : ['foottrends'] },
});

const narrow = (known: FootKnown): Plan => ({
  columns: [
    [6, [known.figure ? ['figure', 8] : ['timeline', 8], ['footvitals', 5], ['gear', 9], ['location', 3], ['lastship', 3], ['environment', 2], ['contract', 2], ['status', 2], ...(known.figure ? ([['timeline', 5]] as Panel[]) : []), ['foottrends', 3]]],
  ],
});

const plan = (size: SizeClass, known: FootKnown): Plan =>
  size === 'large' ? three(5, 6, 5, known) : size === 'medium' ? three(4, 4, 4, known) : size === 'ultra' ? three(7, 10, 7, known) : size === 'narrow' ? narrow(known) : halves(known);

/**
 * Of another player there can be next to nothing under the vitals: then their timeline stands there, and the
 * column they would share it with keeps the gear.
 */
function filled(size: SizeClass, known: FootKnown, p: Plan): Plan {
  const under = ['lastship', 'environment', 'status', 'contract'] as const;
  // without a figure the timeline already stands elsewhere
  if (size === 'narrow' || !known.figure || under.some((id) => known[id])) return p;
  const first = p.columns[0];
  const lines = p.columns[0][1].reduce((n, panel) => n + panel[1], 0);
  const top: Panel[] = [['footvitals', p.under ? 4 : 3], ...(known.location ? ([['location', 2]] as Panel[]) : [])];
  const rest = lines - top.reduce((n, panel) => n + panel[1], 0);
  return {
    columns: [[first[0], [...top, ['timeline', rest]]], ...p.columns.slice(1).map(([w, panels]) => [w, panels.filter((x) => x[0] !== 'timeline')] as [number, Panel[]])],
    under: p.under && { lines: p.under.lines, ids: ['foottrends'] },
  };
}

export function footLayout(size: SizeClass, known: FootKnown): LayoutItem[] {
  const has = (id: string) => (id === 'footvitals' || id === 'timeline' ? true : id === 'foottrends' ? known.trends : known[id as keyof FootKnown]);
  const { columns, under } = filled(size, known, plan(size, known));
  const cols = SIZES[size].cols;
  const total = columns.reduce((s, [, panels]) => Math.max(s, panels.reduce((n, p) => n + p[1], 0)), 0);
  let shown = columns
    .map(([w, panels]) => {
      const kept: Panel[] = [];
      let owed = 0;
      for (const [id, lines] of panels) {
        if (has(id)) {
          kept.push([id, lines + owed]);
          owed = 0;
        } else if (kept.length) kept[kept.length - 1][1] += lines;
        else owed += lines;
      }
      return { w: w * 2, kept };
    })
    .filter((c) => c.kept.length);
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
