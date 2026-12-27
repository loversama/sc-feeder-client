/** The colour check: a theme that fails it must not ship. `checkTheme` returns what is wrong, in words. */
import type { Theme, ThemeColors } from './types';

/** Meaning colours, the same in every theme. They have to stay readable on every theme's surfaces. */
export const FIXED = {
  ok: '#4ade80',
  warn: '#fbbf24',
  orange: '#fb965c',
  bad: '#f87171',
  you: '#dee2ee',
  party: '#6fe3d2',
} as const;

type Rgb = [number, number, number];

/** `#rrggbb` or `rgba()`; a see-through colour is laid over `under`. */
export function rgb(color: string, under: Rgb = [0, 0, 0]): Rgb {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) as Rgb;
  const see = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(color);
  if (!see) throw new Error(`not a colour: ${color}`);
  const a = Number(see[4]);
  return [1, 2, 3].map((i) => Number(see[i]) * a + under[i - 1] * (1 - a)) as Rgb;
}

const linear = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));

const luminance = (c: Rgb) => 0.2126 * linear(c[0]) + 0.7152 * linear(c[1]) + 0.0722 * linear(c[2]);

export function contrast(a: string, b: string): number {
  const under = rgb(b);
  const x = luminance(rgb(a, under));
  const y = luminance(under);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function oklab(color: string): Rgb {
  const [r, g, b] = rgb(color).map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** How different two colours look (OKLab). 0.10 is clearly different. */
export function distance(a: string, b: string): number {
  const x = oklab(a);
  const y = oklab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

const SURFACES = ['bg', 'panel', 'raise'] as const;
const SEE_THROUGH: (keyof ThemeColors)[] = ['line', 'lineSoft', 'track'];
const APART = 0.1;

export function checkTheme(theme: Theme): string[] {
  const c = theme.color;
  const wrong: string[] = [];
  for (const [key, value] of Object.entries(c) as [keyof ThemeColors, string][]) {
    const ok = /^#[0-9a-f]{6}$/i.test(value) || (SEE_THROUGH.includes(key) && /^rgba\([\d\s.,]+\)$/.test(value));
    if (!ok) wrong.push(`${key}: "${value}" is not a plain colour`);
  }
  if (wrong.length) return wrong;

  const readable = (name: string, fg: string, on: string, bg: string, min: number) => {
    const ratio = contrast(fg, bg);
    if (ratio < min) wrong.push(`${name} on ${on}: ${ratio.toFixed(2)} : 1, needs ${min}`);
  };
  for (const surface of SURFACES) {
    for (const key of ['strong', 'text', 'dim', 'faint', 'title', 'accHi', 'heartHi', 'alarmInk'] as const) readable(key, c[key], surface, c[surface], 4.5);
    for (const [name, value] of Object.entries(FIXED)) readable(name, value, surface, c[surface], 4.5);
    for (const key of ['acc', 'data', 'shield', 'heart'] as const) readable(key, c[key], surface, c[surface], 3);
    // the alarm red also writes low numbers
    readable('alarm', c.alarm, surface, c[surface], 4.5);
  }
  readable('onAcc', c.onAcc, 'acc', c.acc, 4.5);
  readable('onAlarm', c.onAlarm, 'alarm', c.alarm, 4.5);

  const apart = (name: string, value: string, from: string, other: string) => {
    const d = distance(value, other);
    if (d < APART) wrong.push(`${name} looks like ${from}: distance ${d.toFixed(3)}, needs ${APART}`);
  };
  // A healthy shield and a calm heart must never read as weak or in danger.
  for (const [name, value] of [['shield', c.shield], ['heart', c.heart], ['heartHi', c.heartHi]] as const) {
    apart(name, value, 'a warning', FIXED.warn);
    apart(name, value, 'a weak shield', FIXED.orange);
    apart(name, value, 'damage', FIXED.bad);
    apart(name, value, 'the alarm', c.alarm);
  }
  // Whatever a theme fills must not pass for the alarm block.
  for (const key of ['acc', 'accHi', 'acc2', 'data', 'title'] as const) apart(key, c[key], 'the alarm', c.alarm);

  const [r, g, b] = rgb(c.alarm);
  if (!(r >= 200 && g <= r * 0.55 && b <= r * 0.55)) wrong.push(`alarm: ${c.alarm} is not a bright red`);
  if (theme.frame.size < 0 || theme.frame.size > 14) wrong.push(`frame size ${theme.frame.size}px is outside 0 to 14`);
  return wrong;
}
