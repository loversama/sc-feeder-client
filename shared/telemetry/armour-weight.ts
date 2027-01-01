/**
 * The weight class of an armour piece, by the game's class name: from the game's item records
 * (shared/data/armour-weights.json, built by scripts/build-armour-weights.mjs). Undefined for everything the records
 * give no weight: undersuits, clothing, weapons, and pieces newer than the dump. Nothing is guessed.
 */
import table from '../data/armour-weights.json';

export type Weight = 'L' | 'M' | 'H';
export const WEIGHT_WORDS: Record<Weight, string> = { L: 'Light', M: 'Medium', H: 'Heavy' };

const read = (lists: Record<string, string>): Map<string, Weight> =>
  new Map((Object.entries(lists) as [Weight, string][]).flatMap(([w, list]) => list.split(' ').filter(Boolean).map((c) => [c, w] as const)));
const classes = read(table.classes);
const prefixes = read(table.prefixes);

export function armourWeight(cls: string | null | undefined): Weight | undefined {
  let c = (cls ?? '').toLowerCase();
  const own = classes.get(c);
  if (own) return own;
  while (c) {
    const rule = prefixes.get(c);
    if (rule) return rule;
    c = c.slice(0, Math.max(0, c.lastIndexOf('_')));
  }
  return undefined;
}
