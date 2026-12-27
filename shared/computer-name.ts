/**
 * A name from the game log that is a computer-flown character, not a player: the game's own entity names, such as
 * `Shipjacker_HUB_Medium_01_001`. RSI has no page for them, so none is asked for.
 */
export const isComputerName = (name: string): boolean => /^(Shipjacker_|PU_|NPC_)|_PU_|_NPC(_|$)|_\d{2}_\d{3}$|_\d{9,}$/.test(name);
