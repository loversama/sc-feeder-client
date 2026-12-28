import './inter.css';
import '../../shared/themes/fonts.css';
import type { PlaceTitle } from '../../shared/place-title';
import { themeById } from '../../shared/themes';
import { LOOKS } from './looks';

declare global {
  interface Window { placeTitleApi: { onShow(cb: (title: PlaceTitle, keepRight: number) => void): void; onCancel(cb: () => void): void; done(): void } }
}

/** The one on screen, and the one waiting for it to fade out. */
let cancel: (() => void) | null = null;
/** It is asked once: asking again would start the fade over. */
let leaving = false;
const leave = () => {
  if (leaving || !cancel) return;
  leaving = true;
  cancel();
};
let next: { title: PlaceTitle; keepRight: number } | null = null;

function play(title: PlaceTitle, keepRight: number): void {
  const look = LOOKS.find((l) => l.id === title.look) ?? LOOKS[0];
  const root = document.getElementById('title')!;
  const done = () => {
    cancel = null;
    leaving = false;
    const after = next;
    next = null;
    if (after) play(after.title, after.keepRight);
    else window.placeTitleApi.done();
  };
  cancel = look.play(root, title, done, {
    theme: themeById(document.documentElement.dataset.theme),
    calm: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    keepRight,
  });
}

window.placeTitleApi.onShow((title, keepRight) => {
  if (!cancel) return play(title, keepRight);
  next = { title, keepRight };
  leave();
});
window.placeTitleApi.onCancel(() => {
  next = null;
  leave();
});
