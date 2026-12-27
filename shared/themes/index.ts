import type { Theme } from './types';
import { DEFAULT_THEME } from './default';
import { GARISH_THEME } from './garish';
import { WORST_THEME } from './worst';
import { MAKER_THEMES } from './list';

export * from './types';
export { DEFAULT_THEME, GARISH_THEME, WORST_THEME };

/** Every theme there is, the made-up ones for tests too. What a player can choose is THEME_LIST (list.ts). */
export const THEMES: readonly Theme[] = [DEFAULT_THEME, ...MAKER_THEMES.map(([t]) => t), GARISH_THEME, WORST_THEME];

/** An unknown name counts as Default. */
export const themeById = (id: string | null | undefined): Theme => THEMES.find((t) => t.id === id) ?? DEFAULT_THEME;
