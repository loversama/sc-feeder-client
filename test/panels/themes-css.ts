/** The themes the size tests dress the pages in, as plain CSS (bundled for themes.cjs). */
import { GARISH_THEME, WORST_THEME } from '../../shared/themes';
import { themeCss } from '../../shared/themes/build';

export const THEMES = [GARISH_THEME, WORST_THEME].map((t) => ({ id: t.id, css: themeCss(t) }));
