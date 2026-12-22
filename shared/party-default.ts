/** The party comes from the game. Pure rules, so they can be tested. */

/** The one line shown once, before sharing with the in-game party starts by default. */
export const PARTY_NOTICE_TEXT = 'Your party can see your ship, location and missions.';
export const PARTY_NOTICE_WHERE = 'Change it in the app under Settings > Sharing.';
/**
 * Which line is due. 'all': never chose, party sharing starts with this line. 'gear': gear and injuries are
 * added to what the party and the orgs already get. 'old': a server from before gear.
 */
export type PartyLine = 'all' | 'gear' | 'old';
export const PARTY_LINE_TEXT: Record<PartyLine, string> = {
  all: 'Your party can see your ship, location and missions; your party and orgs, your gear and injuries.',
  gear: 'Your party and orgs can now see your gear and injuries.',
  old: PARTY_NOTICE_TEXT,
};
export function partyLine(s: { partyNoticeDue?: boolean; gearNoticeDue?: boolean; gearOrgNoticeDue?: boolean }): PartyLine | null {
  if (s.gearNoticeDue === true || s.gearOrgNoticeDue === true) return s.partyNoticeDue === true ? 'all' : 'gear';
  return s.partyNoticeDue === true ? 'old' : null;
}
/**
 * The line to put up now, or null. The party's starts with being in one; gear also goes to the orgs that get live
 * telemetry, so its line is due there without a party too.
 */
export function noticeToOffer(s: { partyNoticeDue?: boolean; gearNoticeDue?: boolean; gearOrgNoticeDue?: boolean; telemetry?: { orgs: string[] } }, inParty: boolean): PartyLine | null {
  const line = partyLine(s);
  return line && (inParty || (s.gearOrgNoticeDue === true && !!s.telemetry?.orgs.length)) ? line : null;
}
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
 * "Don't share" turns off what the line was about. The gear line: gear and injuries only, party and orgs. The others:
 * everything for the party, live telemetry (the ship) included, and gear for the orgs, which the line named too.
 * Nothing else of an org changes. The website sends the same.
 */
export const PARTY_DECLINE = { location: { party: false }, contracts: { party: false }, status: { party: false }, telemetry: { party: false }, gear: { orgs: [] as string[], party: false } };
export const PARTY_DECLINED_TEXT = 'Sharing with your party is off, and your orgs do not see your gear.';
export const GEAR_DECLINE = { gear: { orgs: [] as string[], party: false } };
export const GEAR_DECLINED_TEXT = 'Your party and orgs do not see your gear and injuries.';
export const declineFor = (line: PartyLine) => (line === 'gear' ? { patch: GEAR_DECLINE, text: GEAR_DECLINED_TEXT } : { patch: PARTY_DECLINE, text: PARTY_DECLINED_TEXT });

/** The overlay shows the party while in one, otherwise the org, unless the player picked one. */
export function overlaySource(picked: 'org' | 'party' | null, inParty: boolean): 'org' | 'party' {
  return picked ?? (inParty ? 'party' : 'org');
}

/** A reply to `overlay_party`: is this the party from the game? */
export const isGameParty = (party: unknown): boolean => !!party && typeof party === 'object' && (party as { source?: unknown }).source === 'game';
