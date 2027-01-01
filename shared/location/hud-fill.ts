/**
 * The system's row of the display (never a planet's, which is printed once) in which a few characters could not be read, completed from where the ship was a moment ago:
 * a high digit can only be the one that keeps the number within reach, the last two are worth a metre or two at most.
 * What was read must fit, and what stays open leaves the row out. Never for a first reading. Pure.
 */
import type { Vec } from './geo';

/** Rows as read: characters after `Pos:`, `?` where one could not be made out. */
/** `text`: the two printings laid over each other; `rows`: each as it came out; `alone`: digits only one gave. */
export type Loose = { root: { text: string; alone: number; differ: boolean; rows: string[] } | null };

/** A digit worth this many metres or less is taken as 5 when it is unreadable. */
const SMALL_M = 1;
/** Unreadable digits of one number worth more than that: more than this many, and nothing is made of it. */
const MOST_OPEN = 3;
/** Values that are still possible this close together (metres) are one. */
const SAME_M = 5;

/** As the game prints a number. */
export const printed = (v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(4)}km` : `${v.toFixed(2)}m`);

const isDigit = (c: string) => c >= '0' && c <= '9';

/** One number: `read` laid over `was`, character for character. null: does not fit, or more than one value fits. */
function one(read: string, was: number, reach: number, most: number): { value: number; filled: boolean } | null {
  const like = printed(was);
  if (read.length !== like.length) return null;
  const km = like.endsWith('km');
  const unit = km ? 2 : 1, point = like.indexOf('.');
  const digits = [...like];
  /** Places of digits that are open and matter, with what one step of each is worth, metres. */
  const open: [at: number, worth: number][] = [];
  let filled = false, known = 0, all = 0;
  for (let i = 0; i < like.length - unit; i++) {
    const want = like[i]!, got = read[i]!;
    if (!isDigit(want)) {
      // the sign stands alone before the digits: something else read there is scenery, not another number
      if (got !== want && got !== '?' && !(want === '-' && isDigit(got))) return null;
      continue;
    }
    all++;
    if (isDigit(got) || got === 'O') (digits[i] = got === 'O' ? '0' : got), known++;
    else {
      const worth = 10 ** (i < point ? point - i - 1 : point - i) * (km ? 1000 : 1);
      filled = true;
      if (worth <= SMALL_M * 1.001) digits[i] = '5';
      else open.push([i, worth]);
    }
  }
  if (open.length > most || known * 2 < all) return null;
  const value = () => Number(digits.slice(0, -unit).join('')) * (km ? 1000 : 1);
  let low = Infinity, high = -Infinity;
  const tryFrom = (n: number) => {
    if (n === open.length) {
      const v = value();
      if (Math.abs(v - was) <= reach) (low = Math.min(low, v)), (high = Math.max(high, v));
      return;
    }
    for (let d = 0; d <= 9; d++) (digits[open[n]![0]] = String(d)), tryFrom(n + 1);
  };
  tryFrom(0);
  // none in reach, or several
  return low <= high && high - low <= SAME_M ? { value: (low + high) / 2, filled } : null;
}

/** The three numbers of a row, from its right end, around `was`. */
export function fill(text: string, was: Vec, reach: number, most = MOST_OPEN): { p: Vec; filled: boolean } | null {
  let end = text.length;
  while (end > 0 && text[end - 1] === ' ') end--;
  const p = { x: 0, y: 0, z: 0 };
  let filled = false;
  for (const axis of ['z', 'y', 'x'] as const) {
    const length = printed(was[axis]).length;
    if (end < length) return null;
    const got = one(text.slice(end - length, end), was[axis], reach, most);
    if (!got) return null;
    p[axis] = got.value;
    filled ||= got.filled;
    end -= length;
    // one cell between two numbers
    const between = text[end - 1] ?? '';
    if (axis !== 'x' && between !== ' ' && between !== '?' && !isDigit(between)) return null;
    end--;
  }
  return { p, filled };
}

/** A digit worth this many metres or more moves the position further than its ± would say. */
const LARGE_STEP_M = 10;

/** Whether both printings themselves gave every digit of `p` that is worth `LARGE_STEP_M` or more. Pure. */
export function confirmed(rows: string[], p: Vec): boolean {
  return rows.length === 2 && rows.every((text) => {
    let end = text.trimEnd().length;
    for (const axis of ['z', 'y', 'x'] as const) {
      const like = printed(p[axis]), km = like.endsWith('km'), point = like.indexOf('.');
      const from = end - like.length;
      for (let i = 0; i < like.length - (km ? 2 : 1); i++) {
        const worth = 10 ** (i < point ? point - i - 1 : point - i) * (km ? 1000 : 1);
        if (isDigit(like[i]!) && worth >= LARGE_STEP_M && text[from + i] !== like[i] && !(like[i] === '0' && text[from + i] === 'O')) return false;
      }
      end = from - 1;
    }
    return true;
  });
}
