/**
 * A theme's colours in the names voidlog.gg uses, for its pages inside the app. Colours and nothing else: no texture,
 * no letters, no shapes, and no name of the theme or its maker. The website itself is not changed and not told; in a
 * browser it looks as always.
 *
 * Meaning colours stay the website's own (red danger, amber warning, green OK, ranks), so nothing here can hide a warning.
 */
import type { ThemeColors } from './types';

type Rgb = [number, number, number];
const hex = (c: string): Rgb => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)) as Rgb;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;
const css = (c: Rgb) => `rgb(${c.join(', ')})`;
const soft = (c: Rgb, a: number) => `rgba(${c.join(', ')}, ${a})`;
const BLACK: Rgb = [0, 0, 0], WHITE: Rgb = [255, 255, 255];

/** The website's greys (0 to 255) and what stands there in a theme. */
export function grey(c: ThemeColors, v: number): Rgb {
  const at: Array<[number, Rgb]> = [
    [0, mix(hex(c.bg), BLACK, 0.4)], [10, hex(c.bg)], [21, hex(c.panel)], [38, hex(c.raise)], [66, mix(hex(c.raise), hex(c.faint), 0.32)],
    [115, mix(hex(c.raise), hex(c.faint), 0.85)], [139, hex(c.faint)], [167, hex(c.dim)], [236, hex(c.text)], [255, hex(c.strong)],
  ];
  const i = Math.max(1, at.findIndex(([x]) => x >= v));
  const [x0, a] = at[i - 1], [x1, b] = at[i];
  return mix(a, b, (v - x0) / (x1 - x0));
}

/** The website's scales, light end first as in its main.css, and turned round where the page is marked dark. */
const GREYS = [250, 244, 229, 212, 163, 115, 82, 64, 38, 23, 10];
const STEPS = [50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 950];

export function siteColours(c: ThemeColors): string {
  const acc = hex(c.acc), hi = hex(c.accHi), bg = hex(c.bg), strong = hex(c.strong), text = hex(c.text);
  const deep = mix(acc, bg, 0.2);
  const accents: Rgb[] = [mix(hi, WHITE, 0.82), mix(hi, WHITE, 0.62), mix(hi, WHITE, 0.36), hi, acc, deep, mix(acc, bg, 0.32), mix(acc, bg, 0.45), mix(acc, bg, 0.58), mix(acc, bg, 0.7), mix(acc, bg, 0.82)];
  const scale = (name: string, list: Rgb[]) => STEPS.map((s, i) => `--color-${name}-${s}: ${list[i].join(' ')};`).join(' ');
  const greys = GREYS.map((v) => grey(c, v));
  const g = (v: number) => css(grey(c, v));
  const set = (o: Record<string, string>, head: string) => Object.entries(o).map(([k, v]) => `--${head}-${k}: ${v};`).join(' ');
  const line = { soft: soft(text, 0.09), plain: soft(text, 0.15), strong: soft(text, 0.26) };
  const vl = {
    bg: css(bg), 'bg-sunk': g(5), surface: css(hex(c.panel)), 'surface-2': css(hex(c.raise)), 'surface-3': g(48), stage: css(mix(bg, hex(c.panel), 0.3)),
    scrim: `linear-gradient(180deg, ${soft(bg, 0.35)} 0%, ${soft(bg, 0.82)} 62%, ${css(bg)} 100%)`,
    'line-soft': line.soft, line: line.plain, 'line-strong': line.strong,
    text: css(text), 'text-2': css(hex(c.dim)), 'text-3': css(hex(c.faint)), 'text-4': g(95), 'text-on-acc': css(hex(c.onAcc)), 'text-strong': css(strong),
    acc: css(acc), 'acc-hi': css(hi), 'acc-deep': css(deep), 'acc-ink': css(mix(hi, WHITE, 0.3)), 'acc-soft': soft(acc, 0.12), 'acc-line': soft(acc, 0.45), 'series-1': css(acc),
  };
  const vtd = {
    acc: css(acc), 'acc-hi': css(hi), 'acc-deep': css(deep), text: css(text), dim: css(hex(c.dim)), faint: css(hex(c.faint)),
    bg: css(bg), panel: css(hex(c.panel)), raise: css(hex(c.raise)), line: line.plain, 'line-soft': line.soft,
  };
  const page = {
    background: g(10), surface: g(17), 'surface-secondary': g(26), 'surface-tertiary': g(36), 'surface-hover': g(42),
    'text-primary': g(255), 'text-secondary': g(163), 'text-tertiary': g(130), 'text-muted': g(105), 'text-disabled': g(70),
    accent: g(228), 'accent-hover': g(214), 'accent-active': g(163), 'accent-subtle': g(39), 'brand-primary': g(244), 'brand-secondary': g(228), 'brand-muted': g(115),
    interactive: g(228), 'interactive-hover': g(244), 'interactive-pressed': g(163), border: g(39), 'border-light': g(66), 'border-accent': g(84),
  };
  const settings = {
    'bg-primary': g(10), 'bg-surface': g(17), 'bg-secondary': g(26), 'bg-tertiary': g(36), 'bg-hover': g(42), 'bg-glass': soft(grey(c, 17), 0.95),
    'text-primary': g(255), 'text-secondary': g(163), 'text-tertiary': g(130), 'text-muted': g(105), 'text-disabled': g(70),
    'accent-primary': soft(acc, 0.8), 'accent-hover': soft(acc, 0.9), 'accent-active': soft(hi, 0.9), 'accent-subtle': soft(acc, 0.1), 'accent-border': soft(acc, 0.3),
    'border-primary': soft(grey(c, 66), 0.6), 'border-secondary': soft(grey(c, 84), 0.4), 'border-subtle': soft(grey(c, 84), 0.8),
  };
  return [
    `:root { ${scale('charcoal', greys)} ${scale('primary', accents)} ${set(vl, 'vl')} ${set(page, 'color')} ${set(settings, 'settings')} }`,
    `.dark { ${scale('charcoal', [...greys].reverse())} ${scale('primary', [...accents].reverse())} }`,
    `:root, .vtd, .vtd-tokens, .void-ui { ${set(vtd, 'vtd')} }`,
  ].join('\n');
}
