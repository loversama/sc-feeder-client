import type { Theme } from '../../shared/themes/types';
import { showPlaceTitle, type PlaceTitle } from './place-title';

export type Showing = { theme: Theme; calm: boolean; keepRight: number };
export type Look = { id: string; label: string; play(root: HTMLElement, t: PlaceTitle, done: () => void, ctx: Showing): () => void };

const look = (id: string, label: string): Look => ({
  id,
  label,
  play(root, t, done, { theme, calm, keepRight }) {
    const shown = showPlaceTitle(root, { ...t, look: id }, theme, { calm, keepRight });
    void shown.done.then(done);
    return shown.cancel;
  },
});

/** The first one is the default. */
export const LOOKS: readonly Look[] = [look('title', 'Big title'), look('caption', 'Film caption'), look('jump', 'Out of the jump')];
