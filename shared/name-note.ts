/**
 * Contract names as they read. Text packs players install put colour codes and reward notes into the game's own
 * texts ("Missing: Vandal <EM4>[50 Rep]</EM4>"): the name is the words, the note goes beside it, no code is shown.
 * The same function and cases are in the server and the website.
 */
export type NameNote = { name: string; note: string };

/** <EM4>, </i>, and a tag the text broke off in. Never "<= UNINITIALIZED =>": a tag starts with a letter. */
const TAG = /<\/?[a-z][a-z0-9_]*(?:\s[^<>]*)?\/?>|<\/?em\d(?![a-z0-9_])|<\/?[a-z][a-z0-9_]*$/gi;
const NUMBERS = String.raw`\d[\d.,]*(?:\s*\/\s*\d[\d.,]*)*`;
const REWARD = String.raw`(?:${NUMBERS}\s*)?(?:(?:MG\s+)?Scrip|Rep|XP|EP|BP|aUEC)\*?`;
/** [50 Rep], [BP]*, [50/400 Rep, BP] */
const BRACKET = new RegExp(String.raw`\[\s*(${REWARD}(?:\s*[,+|·]\s*${REWARD})*)\s*\]\*?`, 'gi');
/** "100 XP", "200 / 325 / 600 EP" at the end, without brackets */
const BARE = new RegExp(String.raw`(?:^|\s)[-–|(]?\s*(${NUMBERS}\s*(?:Rep|XP|EP))\)?\*?\s*$`, 'i');

const tidy = (s: string) => s.replace(/\s{2,}/g, ' ').trim();

export function nameNote(raw: string | null | undefined): NameNote {
  const notes: string[] = [];
  const keep = (note: string) => notes.push(tidy(note.replace(/\*/g, '').replace(/\s*[,+|]\s+/g, ' · ')));
  let name = tidy((raw ?? '').replace(TAG, '').replace(BRACKET, (_all, note: string) => (keep(note), ' ')));
  const before = notes.length;
  for (let bare = BARE.exec(name); bare; bare = BARE.exec(name)) {
    notes.splice(before, 0, tidy(bare[1]));
    name = tidy(name.slice(0, bare.index));
  }
  if (notes.length) name = name.replace(/[\s\-–|·:,]+$/, '');
  return { name, note: notes.join(' · ') };
}
