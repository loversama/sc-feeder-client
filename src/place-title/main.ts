import type { PlaceTitle } from '../../shared/place-title';
import { LOOKS } from './looks';

declare global {
  interface Window { placeTitleApi: { onShow(cb: (title: PlaceTitle) => void): void; done(): void } }
}

window.placeTitleApi.onShow((title) => {
  const look = LOOKS.find((l) => l.id === title.look) ?? LOOKS[0];
  look.play(document.getElementById('title')!, title, () => window.placeTitleApi.done());
});
