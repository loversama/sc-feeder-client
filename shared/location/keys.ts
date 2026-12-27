/**
 * The keys a player can give to the position and route functions: Windows key code, name. Only keys the game binds to
 * nothing, in any action map, by default (its defaultProfile.xml, game 5.0): F5-F8 and F9/F10 are ship power, Home,
 * End and the page keys are taken too.
 */
export const PICK_KEYS = [[0, 'None'], [0x2d, 'Insert'], [0x2e, 'Delete'], [0x91, 'Scroll Lock'], [0x7c, 'F13'], [0x7d, 'F14']] as const;
export const keyName = (vk: number): string => (vk ? (PICK_KEYS.find(([k]) => k === vk)?.[1] ?? '') : '');
/** A stored key that is not offered any more (an earlier test version had the game's own keys) counts as none. */
export const pickKey = (vk: unknown): number => PICK_KEYS.find(([k]) => k === vk)?.[0] ?? 0;
