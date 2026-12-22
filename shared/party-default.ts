/** The party comes from the game. Pure rules, so they can be tested. */

/** The one line shown once, before sharing with the in-game party starts by default. */
export const PARTY_NOTICE_TEXT = 'Your party can see your ship, location and missions.';
export const PARTY_NOTICE_WHERE = 'Change it in the app under Settings > Sharing.';
/** How long the line has to be on a visible window, in total, before it counts as seen. Closing it counts too. */
export const PARTY_NOTICE_SEEN_MS = 5000;

/** Adds up the time the line was visible. */
export function seenClock(now: () => number = Date.now) {
  let total = 0;
  let since: number | null = null;
  return {
    set(visible: boolean): void {
      if (since !== null) total += now() - since;
      since = visible ? now() : null;
    },
    left: (): number => Math.max(0, PARTY_NOTICE_SEEN_MS - total - (since === null ? 0 : now() - since)),
  };
}

/**
 * "Don't share": nothing for the party, live telemetry (the ship) included. No `orgs`, so every org stays as it
 * is. The website sends the same.
 */
export const PARTY_DECLINE = { location: { party: false }, contracts: { party: false }, status: { party: false }, telemetry: { party: false } };
export const PARTY_DECLINED_TEXT = 'Sharing with your party is off.';

/** The overlay shows the party while in one, otherwise the org, unless the player picked one. */
export function overlaySource(picked: 'org' | 'party' | null, inParty: boolean): 'org' | 'party' {
  return picked ?? (inParty ? 'party' : 'org');
}

/** A reply to `overlay_party`: is this the party from the game? */
export const isGameParty = (party: unknown): boolean => !!party && typeof party === 'object' && (party as { source?: unknown }).source === 'game';
