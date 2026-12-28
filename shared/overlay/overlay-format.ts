/**
 * Display helpers for the in-game party overlay (pure; unit-tested in test/overlay).
 * Colours follow the website's ShipScope / void-ui tokens: brand violet when healthy, amber/orange
 * as it drains, red only for damage and alerts.
 */
import topviews from './fleetyards-topviews.json';

const SHIPS = new Set((topviews as { ships: string[] }).ships);
/** Our website's copy of a ship's top view: only the class is in the address. */
const picture = (k: string) => `https://voidlog.gg/images/ships/top/${k}.webp`;

/** Addresses asked for outside the list that gave no picture: not asked again while this window is open. */
const none = new Set<string>();
export function noPicture(url: string): void {
  if (!SHIPS.has(url.slice(url.lastIndexOf('/') + 1, -5))) none.add(url);
}

/**
 * Top-view picture of a game class name (exact, then trailing tokens dropped), from the list the app ships with.
 * A class that is not in it is asked for as well, so a new ship needs no app update: where there is no picture the
 * outline stays.
 */
export function topViewUrl(className: string | null | undefined): string | null {
  const key = String(className ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').replace(/_\d{5,}$/, '');
  if (!key) return null;
  const parts = key.replace('_hm6_', '_').split('_'); // the HM6 names are the same hulls
  for (let n = parts.length; n >= 2; n--) {
    const k = parts.slice(0, n).join('_');
    if (SHIPS.has(k)) return picture(k);
    if (SHIPS.has(`${k}_gs`)) return picture(`${k}_gs`); // reworked ships are listed as `..._gs`, the game leaves that off
  }
  return parts.length > 1 && !none.has(picture(key)) ? picture(key) : null;
}

/** RSI_Galaxy → { maker: 'RSI', model: 'Galaxy' }; DRAK_Cutlass_Black → { maker: 'DRAK', model: 'Cutlass Black' } */
export function shipLabel(className: string | null | undefined): { maker: string; model: string } {
  const parts = String(className ?? '').split('_').filter(Boolean);
  if (parts.length < 2) return { maker: '', model: parts[0] ?? 'Ship' };
  return { maker: parts[0].toUpperCase(), model: parts.slice(1).join(' ') };
}

/**
 * Shield face colour for a 0..100 level: the app's four steps (shieldFaceColor in the telemetry pages), written
 * out because the overlay does not load their theme.
 */
export function shieldColor(level: number): string {
  if (level >= 63) return '#8484fc';
  if (level >= 45) return '#fbbf24';
  return level >= 20 ? 'color-mix(in oklab, #fbbf24 45%, #f87171)' : '#f87171';
}

/** Health bar colour: same steps as the shields (violet healthy, amber, orange, red critical). */
export const healthColor = shieldColor;

/** A healthy shield in the look's colour; weak, low and critical are the same in every look. */
export const worn = (color: string): string => (color === '#8484fc' ? 'var(--th-shield, #8484fc)' : color);

export type Tone = 'ok' | 'warn' | 'bad' | 'dim';

/** Health bar tone: red below 25 %, amber below 50 %. */
export function healthTone(health: number | null): Tone {
  if (health === null) return 'dim';
  return health < 25 ? 'bad' : health < 50 ? 'warn' : 'ok';
}

/** O2 is shown only when low: < 35 % warn, < 15 % alert. */
export function o2Tone(o2: number | null): Tone | null {
  if (o2 === null || o2 >= 35) return null;
  return o2 < 15 ? 'bad' : 'warn';
}

/**
 * Shield ring segments for a dial with centre (c, c) and radius r. One arc per face, clockwise from the
 * nose; a face at 0 is left out (a gap, like the in-game shield display); one face = a full circle.
 */
export function shieldArcs(faces: number[], shields: number | null, c: number, r: number, gapDeg = 8): Array<{ i: number; n: number; level: number; d: string | null; full: boolean; color: string }> {
  const list = faces.length ? faces : shields === null ? [] : [shields];
  const n = list.length;
  if (!n) return [];
  if (n === 1) return list[0] > 0 ? [{ i: 0, n, level: list[0], d: null, full: true, color: shieldColor(list[0]) }] : [];
  const span = 360 / n;
  const pt = (deg: number) => {
    const a = (deg * Math.PI) / 180;
    return `${(c + r * Math.sin(a)).toFixed(2)} ${(c - r * Math.cos(a)).toFixed(2)}`;
  };
  const out: Array<{ i: number; n: number; level: number; d: string | null; full: boolean; color: string }> = [];
  list.forEach((level, i) => {
    if (level <= 0) return;
    const from = i * span - span / 2 + gapDeg / 2;
    const to = i * span + span / 2 - gapDeg / 2;
    out.push({ i, n, level, d: `M ${pt(from)} A ${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${pt(to)}`, full: false, color: shieldColor(level) });
  });
  return out;
}
