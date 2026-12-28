/**
 * Did the game's chat box open after our Enter? Learned from our own answered tries only: what has an edge after the
 * Enter and had none before it, at the same place every time, is the box. Pure. The pictures are looked at and dropped;
 * what stays, in memory only, is which points of the area those edges are at.
 */
export type ChatPicture = { width: number; height: number; data: Uint8Array };
export type BoxSeen = 'seen' | 'not seen' | 'unsure';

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

  /** A try the game answered, so the box was open for it. */
  learn(before: ChatPicture, after: ChatPicture): void {
    const size = `${after.width}x${after.height}`;
    if (size !== `${before.width}x${before.height}`) return;
    if (size !== this.#size) this.forget(), (this.#size = size);
    const came = (i: number) => edge(after, i) && !edge(before, i);
    if (!this.#lessons) {
      for (let i = 0; i < after.data.length; i++) if (came(i)) this.#points.push(i);
    } else {
      // the box is there every time; what moved in the game is not
      this.#points = this.#points.filter((i) => edge(after, i));
    }
    this.#lessons++;
    // nothing lasting in common: perhaps the box has been moved
    if (this.#points.length < LEAST_POINTS) this.forget();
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
    if (share > NOT_SEEN) return 'unsure';
    if (++this.#doubts >= DOUBTS) this.forget();
    return 'not seen';
  }
}
