/** The compass strip: what stands where for a given heading. Pure, no imports beyond the sums. */
import { mod, wrap180 } from './geo';

/** Degrees of the circle the strip shows. */
export const VIEW_DEG = 120;

export type CompassMarker = {
  key: string;
  label: string;
  /** Compass degrees from you to it. */
  bearing: number;
  /** Metres. */
  distance: number;
  kind: 'party' | 'place';
};

/** What the window is sent. */
export type CompassState = { heading: number; markers: CompassMarker[] };

export type Tick = { deg: number; x: number; label: string; major: boolean };
/**
 * `x`: where the diamond stands. `row`: the line its words go on, so that none lie over each other; -1 = no room, the
 * diamond alone. `name` is cut to what the strip has room for.
 */
export type Placed = CompassMarker & { x: number; off: -1 | 0 | 1; text: string; name: string; row: number };

const NAMES: Record<number, string> = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };

/** x: 0 = left edge, 1 = right edge, 0.5 = straight ahead. */
export function ticks(heading: number, view = VIEW_DEG): Tick[] {
  const out: Tick[] = [];
  const from = Math.ceil((heading - view / 2) / 5) * 5;
  for (let d = from; d <= heading + view / 2; d += 5) {
    const at = mod(d, 360);
    const label = NAMES[at] ?? (at % 15 === 0 ? String(at) : '');
    out.push({ deg: at, x: 0.5 + (d - heading) / view, label, major: at % 45 === 0 });
  }
  return out;
}

export function distanceText(m: number): string {
  if (m < 995) return `${Math.round(m / 10) * 10} m`;
  return m < 99_500 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 1000)} km`;
}

/** The strip is this wide in pixels, and a letter of its small type about this. */
export const STRIP_PX = 520;
const LETTER_PX = 6.4;
const NAME_MAX = 20;
export const ROWS = 2;

/**
 * Markers on the strip; one that is out of view waits at the edge it is nearer to. People come before places and
 * nearer before farther when there is not room for all the words.
 */
export function place(heading: number, markers: CompassMarker[], view = VIEW_DEG): Placed[] {
  const out: Placed[] = markers.map((m) => {
    const d = wrap180(m.bearing - heading);
    const off = Math.abs(d) <= view / 2 ? 0 : d < 0 ? -1 : 1;
    const name = m.label.length > NAME_MAX ? `${m.label.slice(0, NAME_MAX - 1).trimEnd()}\u2026` : m.label;
    return { ...m, x: off === 0 ? 0.5 + d / view : off < 0 ? 0 : 1, off, text: distanceText(m.distance), name, row: -1 };
  });
  const taken: [number, number][][] = Array.from({ length: ROWS }, () => []);
  const order = [...out].sort((a, b) => Number(a.kind !== 'party') - Number(b.kind !== 'party') || a.distance - b.distance);
  for (const m of order) {
    const width = ((m.name.length + m.text.length + 1) * LETTER_PX + 14) / STRIP_PX;
    // the words stand centred under the diamond, pushed inwards at the ends
    const left = Math.max(0, Math.min(1 - width, m.x - width / 2));
    const row = taken.findIndex((r) => r.every(([a, b]) => left + width <= a || left >= b));
    if (row < 0) continue;
    taken[row].push([left, left + width]);
    m.row = row;
  }
  return out;
}

export const headingText = (h: number) => `${String(Math.round(mod(h, 360)) % 360).padStart(3, '0')}°`;
