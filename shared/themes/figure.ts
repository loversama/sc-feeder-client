/**
 * The colours of the drawn person (src/telemetry/figure) in a theme. Default's are written out; every other theme's are
 * made from its accent: the same lightness part by part, so that injuries stand out on each as they do on Default, with
 * the accent's hue and strength. Where the accent is close to the injury colours (red, orange, amber, yellow) the
 * person is nearly grey instead.
 */
import { themeById } from './index';
import { DEFAULT_THEME } from './default';

/** 0..1 each, sRGB. */
export type Rgb = [number, number, number];
const hex = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;

const DEFAULT_PARTS = {
  armour: hex('#aeaaf8'),
  under: hex('#6f6ca6'),
  carried: hex('#d5d3f2'),
  /** our own suit, where what they wear is not known */
  standin: hex('#4b4970'),
  head: hex('#5d5b80'),
  /** a real head's lights and lenses */
  face: hex('#c4c0ff'),
  /** the shine on an edge, a visor's glass, and the light on what is in the hand */
  spec: [0.8, 0.8, 1] as Rgb,
  glass: [0.07, 0.07, 0.115] as Rgb,
  lit: [0.52, 0.52, 0.99] as Rgb,
};
export type FigureColours = typeof DEFAULT_PARTS;

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const encoded = (v: number) => Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));

/** OKLab as lightness, strength and hue (radians). */
export function lch(c: Rgb): [number, number, number] {
  const [r, g, b] = c.map(linear);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}

function fromLch(L: number, C: number, h: number): Rgb {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(encoded) as Rgb;
}

/**
 * Red to yellow-green, degrees of OKLab hue: where the injury colours are. A theme there has its colour on a healthy
 * person only; once a part is hurt, the rest goes nearly grey.
 */
const WARM = [0, 140] as const;
const degreesOf = (accent: string): [chroma: number, hue: number] => {
  const [, C, h] = lch(hex(accent));
  return [C, ((h * 180) / Math.PI + 360) % 360];
};
export const isWarm = (accent: string) => {
  const [C, degrees] = degreesOf(accent);
  return C > 0.03 && degrees >= WARM[0] && degrees <= WARM[1];
};
/** How much of the accent's strength a warm theme's person keeps while somebody is hurt. */
const HURT_KEEPS = 0.22;

/**
 * Chosen by eye, so that the warm looks differ from each other: hue (OKLab degrees), strength (of Default's, part by
 * part) and lighter (+) or darker (-).
 */
const HEALTHY: Record<string, { hue: number; strength: number; light: number }> = {
  argo: { hue: 62, strength: 0.95, light: 0 }, // orange-ochre
  drake: { hue: 72, strength: 0.66, light: -0.07 }, // amber-brown
  esperia: { hue: 33, strength: 0.9, light: -0.03 }, // red
  vanduul: { hue: 12, strength: 0.42, light: 0.02 }, // bone rose
  greys: { hue: 92, strength: 0.36, light: 0.03 }, // sand
  banu: { hue: 122, strength: 0.8, light: 0 }, // lime
};
/** Three greens close together: apart by lightness and strength. */
const APART: Record<string, { strength: number; light: number }> = {
  kruger: { strength: 1.1, light: -0.06 },
  mirai: { strength: 1.2, light: 0.02 },
  misc: { strength: 0.6, light: 0.04 },
};

/** `id`: the theme on the page ('' or unknown: Default). `hurt`: a part of the person is injured. */
export function figureColours(id: string, hurt = false): FigureColours {
  const theme = themeById(id);
  if (theme === DEFAULT_THEME) return DEFAULT_PARTS;
  const from = lch(hex(DEFAULT_THEME.color.acc));
  const to = lch(hex(theme.color.acc));
  const warm = isWarm(theme.color.acc);
  const own = warm ? HEALTHY[theme.id] : undefined;
  const apart = APART[theme.id];
  const plain = Math.min(1.15, to[1] / from[1]);
  const strength = warm && hurt ? plain * HURT_KEEPS : own ? own.strength : plain * (apart?.strength ?? (warm ? 0.75 : 1));
  const hue = own && !hurt ? (own.hue * Math.PI) / 180 : to[2];
  const light = warm && hurt ? 0 : (own?.light ?? apart?.light ?? 0);
  const turn = (c: Rgb): Rgb => {
    const [L, C, h] = lch(c);
    return fromLch(L + light, C * strength, hue + (h - from[2]));
  };
  return Object.fromEntries(Object.entries(DEFAULT_PARTS).map(([part, c]) => [part, turn(c)])) as FigureColours;
}
