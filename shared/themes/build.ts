import type { Theme, ThemeColors } from './types';
import { FACES } from './faces';

/** `lineSoft` -> `--th-line-soft`. These are the one set of colour names; the pages' own names point at them. */
export const colorVar = (key: keyof ThemeColors) => `--th-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

export function themeVars(theme: Theme): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const key of Object.keys(theme.color) as (keyof ThemeColors)[]) vars[colorVar(key)] = theme.color[key];
  vars['--th-cut'] = `${theme.frame.size}px`;
  vars['--th-face-title'] = FACES[theme.face.title].family;
  vars['--th-face-value'] = FACES[theme.face.value].family;
  vars['--th-face-text'] = FACES[theme.face.text].family;
  vars['--th-face-number'] = FACES[theme.face.number].family;
  vars['--th-title-tracking'] = FACES[theme.face.title].tracking;
  return vars;
}

/** Signs round the words and marks before them: drawn beside the text, so the words themselves are untouched. */
const WRAP = { angles: ["'< '", "' >'"], stars: ["'* '", "' *'"] } as const;
const MARKS: Partial<Record<Theme['title']['mark'], string>> = {
  none: 'display: none;',
  square: 'transform: none;',
  bar: 'transform: none; width: 3px; height: 11px;',
  dot: 'transform: none; border-radius: 50%;',
  triangle: 'transform: none; width: 7px; height: 7px; clip-path: polygon(0 0, 100% 50%, 0 100%);',
  chevron: 'transform: none; width: 7px; height: 9px; clip-path: polygon(0 0, 45% 0, 100% 50%, 45% 100%, 0 100%, 55% 50%);',
};

/** The rules a theme's choices need on the shared panel classes (src/telemetry/parts/frame.css). */
export function themeRules(theme: Theme): string[] {
  const rules: string[] = [];
  const { wrap, mark } = theme.title;
  if (wrap !== 'none') rules.push(`.tl .th-title::before { content: ${WRAP[wrap][0]}; }`, `.tl .th-title::after { content: ${WRAP[wrap][1]}; }`);
  if (MARKS[mark]) rules.push(`.tl .th-mark { ${MARKS[mark]} }`);
  // ornament: large panels only
  if (theme.frame.line === 'double') rules.push('@container p (min-width: 480px) { .tl .th-head { box-shadow: inset 0 -3px 0 -2px var(--tl-line), inset 0 3px 0 -2px var(--tl-line); } }');
  return rules;
}

export function themeCss(theme: Theme): string {
  const body = Object.entries(themeVars(theme)).map(([name, value]) => `  ${name}: ${value};`).join('\n');
  return [`:root {\n${body}\n}`, ...themeRules(theme)].join('\n') + '\n';
}
