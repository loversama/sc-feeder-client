/** The party comes from the game. Pure rules, so they can be tested. */

/** The one line shown once, before sharing with the in-game party starts by default. */
export const PARTY_NOTICE_TEXT = 'Your party can see your ship, health, location and missions.';

/** The overlay shows the party while in one, otherwise the org, unless the player picked one. */
export function overlaySource(picked: 'org' | 'party' | null, inParty: boolean): 'org' | 'party' {
  return picked ?? (inParty ? 'party' : 'org');
}

/** A reply to `overlay_party`: is this the party from the game? */
export const isGameParty = (party: unknown): boolean => !!party && typeof party === 'object' && (party as { source?: unknown }).source === 'game';
