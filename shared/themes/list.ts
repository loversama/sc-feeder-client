import type { Theme, ThemeColors } from './types';
import { DEFAULT_THEME } from './default';
import { AEGIS } from './makers/aegis';
import { ANVIL } from './makers/anvil';
import { AOPOA } from './makers/aopoa';
import { ARGO } from './makers/argo';
import { BANU } from './makers/banu';
import { CO } from './makers/co';
import { CRUSADER } from './makers/crusader';
import { DRAKE } from './makers/drake';
import { ESPERIA } from './makers/esperia';
import { GATAC } from './makers/gatac';
import { GREYCAT } from './makers/greycat';
import { GREYS } from './makers/greys';
import { KRUGER } from './makers/kruger';
import { MIRAI } from './makers/mirai';
import { MISC } from './makers/misc';
import { ORIGIN } from './makers/origin';
import { RSI } from './makers/rsi';
import { TUMBRIL } from './makers/tumbril';
import { VANDUUL } from './makers/vanduul';

/** What the setting, the windows and Auto need to know about a theme. The drawing itself is `themes/<id>.css` (scripts/themes/build.mjs). */
export interface ThemeEntry {
  /** kept in players' settings: never changes */
  id: string;
  name: string;
  /** first part of the game's class names (`DRAK_Cutlass_Black`) */
  makers: readonly string[];
  color: ThemeColors;
}

/** The finished makers' themes by name. A new one is its two files in makers/ and one line here. */
export const MAKER_THEMES: readonly (readonly [Theme, ...string[]])[] = [
  [AEGIS, 'AEGS'],
  [ANVIL, 'ANVL'],
  [AOPOA, 'XIAN', 'XNAA'],
  [ARGO, 'ARGO'],
  [BANU, 'BANU'],
  [CO, 'CNOU'],
  [CRUSADER, 'CRUS'],
  [DRAKE, 'DRAK'],
  [ESPERIA, 'ESPR'],
  [GATAC, 'GAMA'],
  [GREYS, 'GLSN'],
  [GREYCAT, 'GRIN'],
  [KRUGER, 'KRIG'],
  [MIRAI, 'MRAI'],
  [MISC, 'MISC'],
  [ORIGIN, 'ORIG'],
  [RSI, 'RSI'],
  [TUMBRIL, 'TMBL'],
  [VANDUUL, 'VNCL'],
];

/** Every theme a player can choose, Default first. */
export const THEME_LIST: readonly ThemeEntry[] = ([[DEFAULT_THEME], ...MAKER_THEMES] as const).map(([{ id, name, color }, ...makers]) => ({ id, name, makers, color }));

/** `DRAK` -> `drake`. A maker without a theme is `default`. */
export const themeForMaker = (code: string): string => THEME_LIST.find((t) => t.makers.includes(code))?.id ?? DEFAULT_THEME.id;
