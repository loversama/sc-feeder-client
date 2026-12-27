/**
 * The picture of a ship from the side, nose to the right, for the landing display: which ships have one, its size, and
 * where feet can stand under the hull. Made by scripts/ship-sides. A ship without one gets a neutral mark, never
 * another ship's picture.
 */
import sides from './ship-sides.json';

const ALL = sides as Record<string, number[]>;
export type ShipSide = { url: string; w: number; h: number; /** Along the length and up from the lowest point, 0..1. */ feet: Array<{ x: number; up: number }> };

export function shipSide(className: string | null | undefined): ShipSide | null {
  const parts = String(className ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '').replace(/_\d{5,}$/, '').replace('_hm6_', '_').split('_');
  for (let n = parts.length; n >= 2; n--) {
    const k = parts.slice(0, n).join('_');
    // reworked ships are listed as `..._gs`, the game leaves that off
    const key = ALL[k] ? k : ALL[`${k}_gs`] ? `${k}_gs` : '';
    if (!key) continue;
    const [w, h, ...f] = ALL[key];
    return { url: `https://voidlog.gg/images/ships/side/${key}.webp`, w, h, feet: f.length ? [{ x: f[0] / 100, up: f[1] / 100 }, { x: f[2] / 100, up: f[3] / 100 }] : [] };
  }
  return null;
}
