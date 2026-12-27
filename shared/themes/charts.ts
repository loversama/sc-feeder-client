/**
 * How each maker draws a line of readings and the two totals of the ship. Pure numbers and paths; the paint is in
 * gauges/<id>.css. Default and makers without an entry keep the plain line and the lying bars.
 *
 * Whatever the drawing, it is made from the same readings. Where several share one step, the step stands for the one that
 * matters: the highest speed or pulse, the lowest hull or shield. A peak is never drawn lower than it was.
 */
export interface Chart {
  /** `line` from reading to reading, `steps` with square corners, `blocks` as columns of their own */
  shape: 'line' | 'steps' | 'blocks';
  /** readings to a step or block */
  per?: number;
  /** the line's layers from the bottom up; all take the same path */
  layers: readonly ('halo' | 'line' | 'core')[];
  /** a dot on the newest reading, or a plumb line with a dot at the highest one */
  mark?: 'now' | 'peak';
}
export interface Gauges {
  chart?: Chart;
  /** hull and shields as upright columns where the panel has the height */
  columns?: boolean;
}

export const GAUGES: Readonly<Record<string, Gauges>> = {
  aopoa: { chart: { shape: 'line', layers: ['halo', 'line'], mark: 'peak' }, columns: true },
  banu: { chart: { shape: 'line', layers: ['halo', 'line'], mark: 'now' } },
  anvil: { chart: { shape: 'blocks', per: 3, layers: [] }, columns: true },
};
export const gaugesOf = (id: string): Gauges => GAUGES[id] ?? {};

export const W = 200;
export const H = 60;
const f = (n: number) => Number(n.toFixed(1));

export interface Drawn {
  line: string;
  area: string;
  /** where the mark stands */
  mark: { x: number; y: number } | null;
}
export interface Readings {
  /** oldest first; null = no reading, a gap */
  points: readonly (number | null)[];
  min: number;
  max?: number;
  /** which reading a step stands for */
  keep: 'high' | 'low';
  /** the newest reading's second: steps hold on to the clock, so they move along and don't shimmer */
  at: number;
}

export function drawChart(chart: Chart, r: Readings): Drawn | null {
  const p = r.points;
  const known = p.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  const lo = Math.min(r.min, ...known), hi = Math.max(r.max ?? -Infinity, ...known, lo + 1e-6);
  const y = (v: number) => f(H - 1.5 - ((v - lo) / (hi - lo)) * (H - 4));
  const x = (i: number) => f((i / (p.length - 1)) * W);
  const runs: Array<{ line: string; from: number; to: number }> = [];
  let area = '';

  if (chart.shape === 'line') {
    let start = -1;
    const close = (end: number) => {
      if (start >= 0) runs.push({ line: p.slice(start, end).map((v, k) => `${x(start + k)} ${y(v as number)}`).join('L'), from: x(start), to: x(end - 1) });
      start = -1;
    };
    p.forEach((v, i) => { if (v === null) close(i); else if (start < 0) start = i; });
    close(p.length);
  } else {
    const per = chart.per ?? 1, first = r.at - (p.length - 1);
    const steps: Array<{ a: number; b: number; v: number | null }> = [];
    let turn = NaN;
    p.forEach((v, i) => {
      const n = Math.floor((first + i) / per), last = steps[steps.length - 1];
      if (n !== turn) steps.push({ a: x(Math.max(0, i - 0.5)), b: x(Math.min(p.length - 1, i + 0.5)), v });
      else {
        last.b = x(Math.min(p.length - 1, i + 0.5));
        if (v !== null) last.v = last.v === null ? v : r.keep === 'low' ? Math.min(last.v, v) : Math.max(last.v, v);
      }
      turn = n;
    });
    if (chart.shape === 'blocks') {
      for (const s of steps) if (s.v !== null) area += `M${s.a} ${H}V${y(s.v)}H${f(Math.max(s.a + 0.2, s.b - (s.b - s.a) * 0.28))}V${H}Z`;
      return { line: '', area, mark: markOf() };
    }
    let run: (typeof runs)[number] | null = null;
    for (const s of steps) {
      if (s.v === null) { run = null; continue; }
      if (!run) runs.push((run = { line: `${s.a} ${y(s.v)}H${s.b}`, from: s.a, to: s.b }));
      else { run.line += `V${y(s.v)}H${s.b}`; run.to = s.b; }
    }
  }
  for (const run of runs) area += `M${run.from} ${H}L${run.line}L${run.to} ${H}Z`;
  return { line: runs.map((run) => `M${run.line}`).join(''), area, mark: markOf() };

  function markOf(): Drawn['mark'] {
    if (!chart.mark) return null;
    let at = p.length - 1;
    if (chart.mark === 'peak') p.forEach((v, i) => { if (v !== null && v > (p[at] ?? -Infinity)) at = i; });
    const v = p[at];
    return v === null || v <= lo ? null : { x: x(at), y: y(v) };
  }
}
