/**
 * Sticks, pads and pedals as Windows itself reads them: an axis that moved or a button held is input, like a key.
 * Read only. Pure; the Windows calls are in electron/modules/location/win-sticks.ts.
 */

/** One device: its axes, the buttons held as bits, and the hat (0xffff = centred). */
export type StickReading = { id: number; axes: number[]; buttons: number; pov: number };

/** Axes run from 0 to 65535; this much is a move and not noise. */
export const AXIS_MOVE = Math.round(65535 * 0.03);
/** An axis that moves without a pause, or a switch that stays on, this long is a fault of the device: left out. */
export const NOISY_MS = 60_000;
const PAUSE_MS = 1000;

type Axis = { ref: number; since: number | null; movedAt: number; ignored: boolean };

export class StickWatch {
  #axes = new Map<string, Axis>();
  #held = new Map<number, Map<number, number>>();
  /** Set once something was left out, for one line in the log. */
  ignored = false;

  /** True when somebody moved or holds something since the last look. */
  look(readings: StickReading[], now: number): boolean {
    let used = false;
    for (const r of readings) {
      r.axes.forEach((value, i) => {
        const key = `${r.id}:${i}`;
        const a = this.#axes.get(key);
        if (!a) return void this.#axes.set(key, { ref: value, since: null, movedAt: 0, ignored: false });
        if (Math.abs(value - a.ref) <= AXIS_MOVE) return;
        a.ref = value;
        if (a.since === null || now - a.movedAt > PAUSE_MS) a.since = now;
        a.movedAt = now;
        if (now - a.since >= NOISY_MS) a.ignored = this.ignored = true;
        if (!a.ignored) used = true;
      });
      const since = this.#held.get(r.id) ?? new Map<number, number>();
      this.#held.set(r.id, since);
      for (let bit = 0; bit < 33; bit++) {
        const down = bit < 32 ? ((r.buttons >>> bit) & 1) === 1 : r.pov !== 0xffff;
        if (!down) since.delete(bit);
        else {
          if (!since.has(bit)) since.set(bit, now);
          if (now - since.get(bit)! < NOISY_MS) used = true;
          else this.ignored = true;
        }
      }
    }
    return used;
  }
}
