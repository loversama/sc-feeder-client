import type { PlaceTitle } from '../../shared/place-title';
import type { Theme } from '../../shared/themes';
import { showPlaceTitle, type Drawn } from './place-title';

export type LookContext = {
  /** the theme showing now: fonts, colours and lines come from it */
  theme: Theme;
  /** reduced motion is on: fades only */
  calm: boolean;
  /** pixels at the right edge taken by the party list */
  keepRight: number;
};
export type Look = {
  id: string;
  /** as Settings lists it under "Style" */
  label: string;
  /**
   * Draws the name into `root` (the game's whole picture, transparent) and calls `done` when over. Returns a cancel,
   * which fades out and then calls `done`.
   */
  play(root: HTMLElement, title: PlaceTitle, done: () => void, ctx: LookContext): () => void;
};

const look = (id: string, label: string, pick: (t: PlaceTitle) => Drawn): Look => ({
  id,
  label,
  play(root, t, done, { theme, calm, keepRight }) {
    const shown = showPlaceTitle(root, t, pick(t), theme, { calm, keepRight });
    void shown.done.then(done);
    return shown.cancel;
  },
});

/** The first entry is the default: the big title, and after a quantum jump the one that comes out of the depth. */
export const LOOKS: Look[] = [
  look('title', 'Big title, out of the depth after a jump', (t) => (t.kind === 'jump' ? 'jump' : 'title')),
  look('title-only', 'Big title only', () => 'title'),
  look('caption', 'Film caption, bottom right', () => 'caption'),
  look('movie', 'Movie, white, bottom left', () => 'movie'),
];
