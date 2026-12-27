import type { Theme, ThemeColors } from './types';
import { FACES } from './faces';

/** `lineSoft` -> `--th-line-soft`. These are the one set of colour names; the pages' own names point at them. */
export const colorVar = (key: keyof ThemeColors) => `--th-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export function themeVars(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const key of Object.keys(theme.color) as (keyof ThemeColors)[]) vars[colorVar(key)] = theme.color[key];
  vars['--th-cut'] = `${theme.frame.size}px`;
  vars['--th-face-title'] = FACES[theme.face.title].family;
  vars['--th-face-number'] = FACES[theme.face.number].family;
  vars['--th-title-tracking'] = FACES[theme.face.title].tracking;
  return vars;
}

export function themeCss(theme: Theme): string {
  const body = Object.entries(themeVars(theme)).map(([name, value]) => `  ${name}: ${value};`).join('\n');
  return `:root {\n${body}\n}\n`;
}
