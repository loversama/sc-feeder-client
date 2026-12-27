import type { Theme } from './types';
import { DEFAULT_THEME } from './default';
import { GARISH_THEME } from './garish';
import { WORST_THEME } from './worst';

export * from './types';
export { DEFAULT_THEME, GARISH_THEME, WORST_THEME };

/** Every theme there is. A maker's theme is one file and one line here. */
export const THEMES: readonly Theme[] = [DEFAULT_THEME, GARISH_THEME, WORST_THEME];

/** An unknown name counts as Default. */
export const themeById = (id: string | null | undefined): Theme => THEMES.find((t) => t.id === id) ?? DEFAULT_THEME;
