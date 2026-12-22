/** Whether the player is in a party in the game (set by party-watch.ts). No imports: config-manager reads it. */
let inParty = false;
export const isInGameParty = (): boolean => inParty;
export const setInGameParty = (on: boolean): void => {
  inParty = on;
};
