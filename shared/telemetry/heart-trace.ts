/**
 * The heart monitor's trace, whole in this one file (no imports), so the app and the website can carry the same one.
 *
 * Built to be cheap to paint beside a running game. The line is painted once. A cover in the panel's colour slides
 * over it, clear just behind the head and dim elsewhere, and the caller steps it and the head dot a few times a
 * second. Only transforms change, nothing is painted again between steps, and no animation runs.
 */

/**
 * Steps a second. What the trace costs is the number of frames, far more than what moves in one: measured in the app
 * without a graphics card, 12 a second took 15 % of a core, 4 about 5 % and 3 about 3 %.
 */
export const stepsPerSecond = (card: boolean) => (card ? 6 : 4);

/** One beat as [when 0..1, height]: 0 is the baseline, 1 the top of the R spike. P wave, QRS, T wave. */
export const BEAT: ReadonlyArray<readonly [number, number]> = [
  [0, 0], [0.1, 0], [0.14, 0.09], [0.18, 0.13], [0.22, 0.09], [0.26, 0], [0.34, 0],
  [0.37, -0.12], [0.41, 1], [0.45, -0.3], [0.49, 0],
  [0.58, 0], [0.63, 0.12], [0.68, 0.24], [0.72, 0.23], [0.77, 0.1], [0.81, 0],
];
/** Where the R spike is within a beat: the heart icon pulses there. */
export const R_AT = 0.41;

/** Beats a second to sweep at: one beat drawn per real beat. */
export const beatRate = (bpm: number) => Math.max(30, Math.min(220, bpm)) / 60;
/** Beats across the strip: about one per 100 px, so the spikes keep their shape. */
export const beatsFor = (width: number) => Math.max(2, Math.min(7, Math.round(width / 100)));

export type Point = { x: number; y: number };
/** The trace for `beats` beats in a `w` x `h` box. */
export function tracePoints(beats: number, w: number, h: number): Point[] {
  const base = h * 0.7;
  const amp = h * 0.62;
  const out: Point[] = [];
  for (let b = 0; b < beats; b++) for (const [t, v] of BEAT) out.push({ x: ((b + t) / beats) * w, y: base - v * amp });
  out.push({ x: w, y: base });
  return out;
}
export const tracePath = (p: Point[]) => p.map((q, i) => `${i ? 'L' : 'M'}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join('');

/** Height of the trace at `x`. */
export function yAt(p: Point[], x: number): number {
  let i = 1;
  while (i < p.length - 1 && p[i].x < x) i++;
  const a = p[i - 1];
  const b = p[i];
  return b.x === a.x ? b.y : a.y + ((b.y - a.y) * (Math.max(a.x, Math.min(b.x, x)) - a.x)) / (b.x - a.x);
}

/** Pixels erased ahead of the head, and the length of each step of the fading tail behind it. */
export const GAP = 24;
export const TAIL = 32;
/** Line opacity: the bright head end, two steps of fading tail, the older trace. */
export const OPACITY = [1, 0.75, 0.55, 0.38] as const;

/**
 * The cover that slides over the line: twice as wide as the trace, the head in its middle. It hides with the panel's
 * own colour `bg`, so the panel behind must be that one flat colour. The far right end repeats the tail, so the tail
 * carries on round the end of the sweep.
 */
export function coverGradient(bg: string, gap: number = GAP, tailStep: number = TAIL): string {
  const hide = (opacity: number) => `color-mix(in srgb, ${bg} ${Math.round((1 - opacity) * 100)}%, transparent)`;
  const [bright, near, far, old] = OPACITY.map(hide);
  // Up to `end`, where the head is: older, two steps of tail, bright.
  const tail = (end: string) =>
    `${old} 0 calc(${end} - ${3 * tailStep}px), ${far} 0 calc(${end} - ${2 * tailStep}px), ${near} 0 calc(${end} - ${tailStep}px), ${bright} 0 ${end}`;
  return `linear-gradient(90deg, ${tail('50%')}, ${bg} 0 calc(50% + ${gap}px), ${tail('100%')})`;
}

/** The heart icon's size `since` seconds after an R spike: three steps, then still until the next one. */
export const pulseScale = (since: number) => (since < 0.09 ? 1.3 : since < 0.18 ? 1.15 : 1);

export type TraceMode = 'beating' | 'flat' | 'none';
/**
 * Draw into `host` (positioned by the caller; its `color` is the line's colour, `--trace-bg` or `--tl-panel` the flat
 * colour behind it). The cover reaches past `host`, so `host` or a box around it must clip (`overflow: hidden` or
 * `contain: paint`). The line does not depend on the rate, so a new rate repaints nothing. The caller owns the clock:
 * `step(seconds, bpm)` moves the head and returns the heart icon's scale. A change of rate only changes the speed.
 */
export function heartTrace(host: HTMLElement) {
  const NS = 'http://www.w3.org/2000/svg';
  const el = <K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>) => {
    const e = host.ownerDocument.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    return e;
  };
  let w = 0;
  let h = 0;
  let points: Point[] = [];
  let beats = 2;
  let cover: HTMLElement | null = null;
  let head: HTMLElement | null = null;
  let at = -1;
  /** Position in the sweep, in beats. */
  let pos = 0;
  /** Each trace starts somewhere else, so several side by side do not run in step. */
  let start: number | null = Math.random();

  const line = (d: string, opacity = 1) => {
    const s = el('svg', { width: w, height: h, viewBox: `0 0 ${w} ${h}` });
    s.style.cssText = `position:absolute;top:0;left:0;overflow:visible;opacity:${opacity}`;
    s.appendChild(el('path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linejoin': 'round' }));
    host.appendChild(s);
  };
  const add = (tag: string, css: string) => {
    const e = host.ownerDocument.createElement(tag);
    e.style.cssText = `position:absolute;will-change:transform;${css}`;
    host.appendChild(e);
    return e;
  };
  function draw(): void {
    if (!cover || !head) return;
    const x = Math.min(w, Math.round((pos / beats) * w));
    if (x === at) return;
    at = x;
    cover.style.transform = `translateX(${x - w}px)`;
    head.style.transform = `translate(${x}px, ${yAt(points, x)}px)`;
  }

  return {
    /** `animate` false (reduced motion): the whole line, still. `flat` and `none` are a level line. */
    show(mode: TraceMode, animate: boolean, width: number, height: number): void {
      w = width;
      h = height;
      host.textContent = '';
      cover = null;
      head = null;
      at = -1;
      if (!w || !h) return;
      beats = beatsFor(w);
      if (start !== null) pos = start * beats;
      start = null;
      pos %= beats;
      points = tracePoints(beats, w, h);
      if (mode !== 'beating') line(`M0 ${h * 0.7}L${w} ${h * 0.7}`, mode === 'none' ? 0.45 : 1);
      else if (!animate) line(tracePath(points));
      else {
        line(tracePath(points));
        cover = add('div', `top:-2px;bottom:-2px;left:0;width:${2 * w}px;background:${coverGradient('var(--trace-bg, var(--tl-panel, #131317))', Math.min(GAP, Math.round(w * 0.12)), Math.min(TAIL, Math.round(w * 0.16)))}`);
        const dot = h < 30 ? 6 : 8;
        head = add('i', `left:${-dot / 2}px;top:${-dot / 2}px;width:${dot}px;height:${dot}px;border-radius:50%;background:#fff;box-shadow:0 0 0 ${dot / 4}px currentColor`);
        draw();
      }
    },
    step(seconds: number, bpm: number): number {
      if (!cover) return 1;
      const rate = beatRate(bpm);
      // Never a leap after a stall: at most a quarter of a second.
      const passed = Math.min(0.25, seconds);
      pos = (pos + passed * rate) % beats;
      draw();
      // Few steps a second would often miss the spike: the step that passed it always shows the beat.
      const since = ((pos - R_AT + 1) % 1) / rate;
      return since < passed ? pulseScale(0) : pulseScale(since);
    },
  };
}
