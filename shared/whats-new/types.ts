/**
 * The news of one version. One file per version (0.5.0.ts and so on), read by three places: the What's new page,
 * the list in Settings > About and the text of the GitHub release (`npm run release-notes`).
 *
 * Nothing is announced that isn't in the app: a topic starts with `on: false` and is switched on together with
 * the change it tells about. Words are checked by test/whats-new.
 */
export interface Topic {
  /** Off: shown nowhere. */
  on: boolean;
  title: string;
  text: string;
  /** A second sentence, when one isn't enough. */
  more?: string;
  /** File names under PICTURES/<version>/, side by side. The page shows words only when they can't be loaded. */
  pictures: string[];
  /** Which part of the picture stays in view when its space is wider or flatter. */
  keep?: 'top' | 'middle';
}
export interface ThemeChoice {
  id: string;
  name: string;
  picture: string;
}
export interface Release {
  version: string;
  /** Takes the large place, with a button for each look. */
  themes?: Omit<Topic, 'pictures' | 'keep'> & { choices: ThemeChoice[]; /** the one shown first */ first: string };
  topics: Topic[];
  /** Short lines without a picture. */
  also: { on: boolean; text: string }[];
}
/** The pictures live on the website, never in this repository. */
export const PICTURES = 'https://voidlog.gg/images/whats-new/';
