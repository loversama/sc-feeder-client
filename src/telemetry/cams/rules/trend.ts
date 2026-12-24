/** The last two minutes of a ship, one value a second, for the chart in its opened view. Starts when the wall opens. */
import type { Ship } from '../../../../shared/telemetry/live-model';
import type { Trend } from './ship-trip';

export const TREND_S = 120;
type Track = { at: number; speed: (number | null)[]; shields: (number | null)[]; altitude: (number | null)[] };

/** Metres, from the read-out the page shows. */
export const altitudeOf = (s: Ship): number | null => {
  const r = s.readouts.find((x) => x.label === 'Altitude');
  return r ? Number(r.value.replace(/,/g, '')) * (r.unit === 'km' ? 1000 : 1) : null;
};

export function trends() {
  const tracks = new Map<string, Track>();
  return {
    /** Called at any pace. Seconds without data repeat the last value; a longer gap starts a new chart. */
    add(id: string, s: Ship, now: number) {
      const t = Math.floor(now / 1000);
      let k = tracks.get(id);
      if (!k || t - k.at > 30) tracks.set(id, (k = { at: t - 1, speed: [], shields: [], altitude: [] }));
      for (; k.at < t; k.at++) {
        for (const [list, v] of [[k.speed, s.speed], [k.shields, s.shields], [k.altitude, altitudeOf(s)]] as const) {
          list.push(v);
          if (list.length > TREND_S) list.shift();
        }
      }
    },
    of: (id: string): Trend | null => {
      const k = tracks.get(id);
      return k ? { speed: [...k.speed], shields: [...k.shields], altitude: k.altitude.slice(-60) } : null;
    },
    /** The speed with its seconds, as the Flight panel draws it. */
    speeds: (id: string): [number, number | null][] => {
      const k = tracks.get(id);
      return k ? k.speed.map((v, i) => [k.at - k.speed.length + 1 + i, v]) : [];
    },
    /** Whoever is gone. */
    keep(ids: Set<string>) {
      for (const id of tracks.keys()) if (!ids.has(id)) tracks.delete(id);
    },
  };
}
