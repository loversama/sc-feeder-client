/**
 * The Pilot page in a window that never scrolls (plans/low-windows-0400.md section 2), from 960 wide: what stands on it
 * depends on the height alone, and a panel is there whole or not at all. Upright and narrow windows keep their drawings.
 */
import type { Fitted, FootRoom } from './on-foot';

const GAP = 8;
const WIDE = 1700;
/** A step changes only this far past its border, so nothing flickers while a window is dragged. */
const PLAY = 12;
/** The heights the steps start at: the picture, with vitals, with weapons and fuel, complete, complete with space. */
const FROM = [0, 510, 620, 664, 800];

export const pilotStep = (height: number, before = -1): number => {
  const at = (h: number) => FROM.reduce((s, from, i) => (h >= from ? i : s), 0);
  const step = at(height);
  if (before < 0 || step === before) return step;
  return step > before ? Math.max(before, at(height - PLAY)) : Math.min(before, at(height + PLAY));
};

/** A panel in a column: the lowest it is whole with, what the drawing gives it, and its share of what is left. */
export type Box = [id: string, least: number, want: number, share: number];

/** Heights for one column of `height`: everyone's least first, then up to the wishes, then the rest by share. */
export function column(boxes: Box[], height: number): number[] {
  const out = boxes.map((b) => b[1]);
  let spare = height - out.reduce((n, h) => n + h, 0) - GAP * (boxes.length - 1);
  boxes.forEach((b, i) => {
    const n = Math.max(0, Math.min(spare, b[2] - out[i]));
    out[i] += n;
    spare -= n;
  });
  const shares = boxes.reduce((n, b) => n + b[3], 0);
  let left = spare;
  boxes.forEach((b, i) => {
    const n = shares ? Math.floor((spare * b[3]) / shares) : 0;
    out[i] += n;
    left -= n;
  });
  out[out.length - 1] += left;
  return out.map((h) => Math.max(0, h));
}

/**
 * `has` are the panels this page can show at all: of somebody else there is no location or contract, and what is not
 * there leaves its room to the panels above and below.
 */
export function pilotFit(room: FootRoom, step: number, has: ReadonlySet<string>): Fitted {
  const height = Math.floor(room.h);
  const wide = room.w >= WIDE;
  // column units: three equal ones, or 12 / 12 / 8 on a wide screen
  const spans = wide ? [12, 12, 8] : [1, 1, 1];
  const cols = spans.reduce((n, s) => n + s, 0);
  const items: Fitted['items'] = [];
  // in a narrow column the location's cells stand under its name, which takes more height
  const narrow = room.w / 3 < 440 && !wide;
  const locationHigh = narrow ? 124 : 100;
  const place = (boxes: Box[], x: number, w: number, top: number, high: number) => {
    const kept = boxes.filter((b) => has.has(b[0]));
    let y = top;
    column(kept, high).forEach((h, i) => {
      items.push({ id: kept[i][0], x, y, w, h });
      y += h + GAP;
    });
  };
  const columns = (all: Box[][], high: number) => {
    let x = 0;
    all.forEach((boxes, i) => {
      place(boxes, x, spans[i], 0, high);
      x += spans[i];
    });
  };
  /** A line under all three columns. */
  const under = (line: Array<[string, number]>, high: number) => {
    const kept = line.filter(([id]) => has.has(id));
    let x = 0;
    kept.forEach(([id, w], i) => {
      const width = i === kept.length - 1 ? cols - x : w;
      items.push({ id, x, y: height - high, w: width, h: high });
      x += width;
    });
  };
  if (step >= 4 && !wide) {
    const vitals = Math.max(80, Math.round((height - GAP) * 0.13));
    columns(
      [
        [['ship', 240, 0, 6], ['weapons', 100, 200, 3], ['location', locationHigh, locationHigh, 2]],
        [['flight', 290, 0, 6], ['assists', 142, 142, 3], ['fuel', 80, 80, 2]],
        [['systems', 330, 340, 6], ['timeline', 140, 0, 3], ['contract', 80, 80, 2]],
      ],
      height - vitals - GAP,
    );
    under([['vitals', cols]], vitals);
  } else if (step >= 4) {
    const vitals = Math.max(80, Math.round((height - GAP) * 0.11));
    columns(
      [
        [['ship', 240, 0, 5], ['weapons', 100, 200, 2], ['contract', 80, 80, 1]],
        [['flight', 290, 0, 4], ['assists', 142, 142, 2], ['location', locationHigh, locationHigh, 1], ['fuel', 80, 80, 1]],
        [['systems', 330, 340, 5], ['timeline', 140, 0, 3]],
      ],
      height - vitals - GAP,
    );
    under([['vitals', cols]], vitals);
  } else if (step === 3) {
    columns(
      [
        [['ship', 240, 0, 1], ['weapons', 100, 200, 0], ['contract', 80, 80, 0]],
        [['flight', 290, 0, 1], ['assists', 142, 142, 0], ['location', locationHigh, locationHigh, 0]],
        [['systems', 330, 340, 0], ['timeline', 140, 0, 1]],
      ],
      height - 80 - GAP,
    );
    under([['vitals', spans[0] + spans[1]], ['fuel', spans[2]]], 80);
  } else {
    const main = step >= 1 ? height - 80 - GAP : height;
    // the warning lights: two rows, lower in one, and in a very low window the flight panel needs their room
    const lamps = main >= 414 ? 116 : 76;
    const warn: Box[] = main >= 300 ? [['systems', lamps, lamps, 0]] : [];
    const second = step === 2;
    columns(
      [
        [['ship', 240, 0, 1], ...(second ? ([['weapons', 102, 102, 0]] as Box[]) : [])],
        [['flight', Math.min(290, main - lamps - GAP), 0, 1], ...warn, ...(second ? ([['fuel', 102, 102, 0]] as Box[]) : [])],
        [...(main >= 360 ? ([['location', Math.max(116, locationHigh), Math.max(116, locationHigh), 0]] as Box[]) : []), ['timeline', 140, 0, 1]],
      ],
      main,
    );
    if (step >= 1) under([['vitals', cols]], 80);
  }
  return { items, cols };
}
