import type { PlaceTitle } from '../../shared/place-title';

export type Look = {
  id: string;
  /** as Settings lists it under "Style" */
  label: string;
  /** Draws the name into `root` (the game's whole picture, transparent), calls `done` when over. Returns a cancel. */
  play(root: HTMLElement, title: PlaceTitle, done: () => void): () => void;
};

const line = (text: string, style: string) => Object.assign(document.createElement('div'), { textContent: text, style });

/** A plain stand-in until the three looks are in. The first entry is the default. */
export const LOOKS: Look[] = [
  {
    id: 'centre',
    label: 'Centre',
    play(root, t, done) {
      const box = line('', 'position:absolute;left:0;right:0;top:40vh;text-align:center;color:#fff;text-shadow:0 1px 8px #000;font-family:system-ui,sans-serif;opacity:0');
      box.append(line(t.name, 'font-size:6vh;letter-spacing:.3em;text-transform:uppercase'), line([t.body, t.system].filter(Boolean).join(' · '), 'font-size:2vh;letter-spacing:.2em'));
      root.replaceChildren(box);
      const run = box.animate([{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.8 }, { opacity: 0 }], 4000);
      run.onfinish = done;
      return () => run.cancel();
    },
  },
];
