import type { PlaceTitle } from '../../shared/place-title';
import type { Theme } from '../../shared/themes';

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

const line = (text: string, style: string) => Object.assign(document.createElement('div'), { textContent: text, style });

/** A plain stand-in until the three looks are in. The first entry is the default. */
export const LOOKS: Look[] = [
  {
    id: 'title',
    label: 'Big title',
    play(root, t, done) {
      const box = line('', 'position:absolute;left:0;right:0;top:40vh;text-align:center;color:#fff;text-shadow:0 1px 8px #000;font-family:system-ui,sans-serif;opacity:0');
      box.append(line(t.name, 'font-size:6vh;letter-spacing:.3em;text-transform:uppercase'), line([t.body, t.system].filter(Boolean).join(' · '), 'font-size:2vh;letter-spacing:.2em'));
      root.replaceChildren(box);
      let run = box.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 3800);
      run.onfinish = done;
      return () => {
        const from = getComputedStyle(box).opacity;
        run.cancel();
        run = box.animate([{ opacity: from }, { opacity: 0 }], { duration: 180, fill: 'forwards' });
        run.onfinish = done;
      };
    },
  },
];
