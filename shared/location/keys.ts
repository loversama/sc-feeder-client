/**
 * The keys a player can give to the position and route functions: Windows key code, name. Only keys the game binds to
 * nothing, in any action map, by default (its defaultProfile.xml, game 5.0): F5-F8 and F9/F10 are ship power, Home,
 * End and the page keys are taken too.
 */
export const PICK_KEYS = [[0, 'None'], [0x2d, 'Insert'], [0x2e, 'Delete'], [0x91, 'Scroll Lock'], [0x7c, 'F13'], [0x7d, 'F14']] as const;
export const keyName = (vk: number): string => (vk ? (PICK_KEYS.find(([k]) => k === vk)?.[1] ?? '') : '');
/** A stored key that is not offered any more (an earlier test version had the game's own keys) counts as none. */
export const pickKey = (vk: unknown): number => PICK_KEYS.find(([k]) => k === vk)?.[0] ?? 0;
/** Insert: free in the game's default bindings. */
export const DEFAULT_KEY = 0x2d;
/**
 * The key for one /showlocation is Insert for whoever never chose one. Earlier versions stored "none" for them too, so it
 * can't be told from a choice of None: that is taken as never chosen, once. A dropped game key was a choice.
 */
export const askKeyOnce = (vk: number, dropped: number): number => (vk === 0 && !dropped ? DEFAULT_KEY : vk);
/** The keys the earlier test version offered that the game does use. */
const GAME_KEYS = [[0x74, 'F5'], [0x75, 'F6'], [0x76, 'F7'], [0x77, 'F8'], [0x78, 'F9'], [0x79, 'F10'], [0x24, 'Home'], [0x23, 'End'], [0x21, 'Page Up'], [0x22, 'Page Down'], [0x13, 'Pause']] as const;
/** What the settings say beside the field after such a key was let go ('' = nothing to say). */
export function droppedKeyNote(vk: number): string {
  const name = GAME_KEYS.find(([k]) => k === vk)?.[1];
  return name ? `${name} is used by the game, pick another key.` : '';
}
