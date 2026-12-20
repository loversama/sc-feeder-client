/**
 * Readable names for what the game sells. Pure; the table itself (shared/data/item-names.json) is passed in,
 * so only the side that resolves names has to load it.
 *
 * The table is the game's own names (lower-cased class name -> display name), written per patch by the server
 * repo's scripts/import-game-data.mjs from a pinned commit of github.com/StarCitizenWiki/scunpacked-data;
 * shared/data/item-names.source.json says which commit and game version. The dump can be a patch behind the
 * game, so anything newer falls back to tidyItemCode. Game data: Star Citizen Wiki, from Star Citizen (CIG).
 */
export type ItemNames = Record<string, string>;

const MAKERS: Record<string, string> = {
  aegs: 'Aegis', anvl: 'Anvil', argo: 'Argo', behr: 'Behring', cnou: 'C.O.', crlf: 'CureLife', crus: 'Crusader', drak: 'Drake', espr: 'Esperia', gama: 'Gatac',
  gmni: 'Gemini', grin: 'Greycat', hrst: 'Hurston', klwe: 'Klaus & Werner', krig: 'Kruger', ksar: 'Kastak Arms', misc: 'MISC', mrai: 'Mirai', orig: 'Origin', rsi: 'RSI', volt: 'VOLT', tmbl: 'Tumbril', vncl: 'Vanduul',
};
const WORDS: Record<string, string> = { mag: 'magazine', lmg: 'LMG', smg: 'SMG', scu: 'SCU', medgun: 'medical device', vial: 'refill', gatling: 'gatling', fps: 'FPS', scitem: '', carryable: '', inventorycontainer: 'container', dec: '' };

/** "klwe_rifle_energy_09_mag" -> "Klaus & Werner rifle energy magazine": not pretty, but never a raw code. */
export function tidyItemCode(code: string): string {
  const parts = code.replace(/([a-z])([A-Z])/g, '$1_$2').split(/[_\s-]+/).filter(Boolean);
  const maker = MAKERS[parts[0]?.toLowerCase() ?? ''];
  const words = (maker ? parts.slice(1) : parts)
    .filter((w) => !/^\d+$/.test(w) && w.length > 1)
    .map((w) => (w.toLowerCase() in WORDS ? WORDS[w.toLowerCase()] : /\d/.test(w) ? w.toUpperCase() : w.toLowerCase()))
    .filter(Boolean);
  const text = [maker, ...words].filter(Boolean).join(' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : code || 'Unknown item';
}

export function itemName(code: string | undefined | null, names: ItemNames): string {
  const c = (code ?? '').trim();
  if (!c) return 'Unknown item';
  return names[c.toLowerCase()] ?? tidyItemCode(c);
}
