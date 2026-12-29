/**
 * Did the game's chat box open after our Enter? Learned from tries the game answered, so the box was open: what has an
 * edge just before the paste and none before Enter or after closing, at the same place every time, is the box. Pure. The
 * pictures are looked at and dropped; what is kept is which points of the picture those edges are at.
 */
export type ChatPicture = { width: number; height: number; data: Uint8Array };
export type BoxSeen = 'seen' | 'not seen' | 'unsure';
export type ChatLessons = { size: string; lessons: number; points: number[] };

/** Brightness step between neighbours that counts as an edge. */
const STEP = 24;
/** Answered tries before anything is said. */
export const LESSONS = 3;
/** Fewer points than this are no box. */
export const LEAST_POINTS = 80;
/** This share of the learned points is there: the box is. */
const SEEN = 0.85;
/** No more than this share: it isn't. */
const NOT_SEEN = 0.15;
/** So often "not seen" in a row and the lesson is taken to be wrong. */
export const DOUBTS = 2;

function edge(p: ChatPicture, i: number): boolean {
  const v = p.data[i];
  return ((i + 1) % p.width !== 0 && Math.abs(v - p.data[i + 1]) > STEP) || (i + p.width < p.data.length && Math.abs(v - p.data[i + p.width]) > STEP);
}

export class ChatBox {
  #points: number[] = [];
  #lessons = 0;
  #size = '';
  #doubts = 0;

  forget(): void {
    this.#points = [];
    this.#lessons = this.#doubts = 0;
    this.#size = '';
  }

  /** Learned, and for a picture of this size: another resolution is learned anew. */
  knows(p: ChatPicture): boolean {
    return this.learned && this.#size === `${p.width}x${p.height}`;
  }

  /** A try the game answered, so the box was open for it. `closed`: once it was shut again. Returns the lasting edge points. */
  learn(before: ChatPicture, after: ChatPicture, closed?: ChatPicture | null): number {
    const size = `${after.width}x${after.height}`;
    if (size !== `${before.width}x${before.height}`) return 0;
    if (size !== this.#size) this.forget(), (this.#size = size);
    const shut = closed && `${closed.width}x${closed.height}` === size ? closed : null;
    const came = (i: number) => edge(after, i) && !edge(before, i) && !(shut && edge(shut, i));
    if (!this.#lessons) {
      for (let i = 0; i < after.data.length; i++) if (came(i)) this.#points.push(i);
    } else {
      // the box is there every time; what moved in the game is not
      this.#points = this.#points.filter((i) => edge(after, i) && !(shut && edge(shut, i)));
    }
    this.#lessons++;
    const lasting = this.#points.length;
    // nothing lasting in common: perhaps the box has been moved
    if (lasting < LEAST_POINTS) this.forget();
    return lasting;
  }

  judge(before: ChatPicture, after: ChatPicture): BoxSeen {
    const size = `${after.width}x${after.height}`;
    if (this.#lessons < LESSONS || size !== this.#size || size !== `${before.width}x${before.height}`) return 'unsure';
    let there = 0, already = 0;
    for (const i of this.#points) {
      if (edge(after, i)) there++;
      if (edge(before, i)) already++;
    }
    const share = there / this.#points.length;
    // something was at these places before the Enter: they tell nothing this time
    if (already / this.#points.length > NOT_SEEN) return 'unsure';
    if (share >= SEEN) return (this.#doubts = 0), 'seen';
    return share > NOT_SEEN ? 'unsure' : 'not seen';
  }

  /** A try ended without the box ever being seen. After a few in a row the lesson is taken to be wrong. */
  missed(): void {
    if (++this.#doubts >= DOUBTS) this.forget();
  }

  get learned(): boolean {
    return this.#lessons >= LESSONS;
  }

  /** How many more answered commands it takes. */
  get wanted(): number {
    return Math.max(0, LESSONS - this.#lessons);
  }

  /** What is kept between runs: places in the picture, nothing of what was on it. */
  save(): ChatLessons {
    return { size: this.#size, lessons: this.#lessons, points: this.#points };
  }

  load(kept: unknown): void {
    const k = kept as Partial<ChatLessons> | null;
    if (typeof k?.size !== 'string' || !Number.isInteger(k.lessons) || !Array.isArray(k.points) || !k.points.every(Number.isInteger)) return;
    if (k.lessons! < 1 || k.points.length < LEAST_POINTS) return;
    this.#size = k.size;
    this.#lessons = k.lessons!;
    this.#points = [...k.points];
  }
}
