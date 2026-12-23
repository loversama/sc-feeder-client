/** The party comes from the game. Pure rules, so they can be tested. */

/** The one line shown once, before sharing with the in-game party starts by default. */
export const PARTY_NOTICE_TEXT = 'Your party can see your health, ship, location and contracts.';
/** For the website; the app's line has a Settings button instead. */
export const PARTY_NOTICE_WHERE = 'Change it in the app under Settings > Sharing.';
/**
 * Which line is due. 'all': never chose, party sharing starts with this line. 'gear', 'gear-party', 'gear-orgs':
 * gear and injuries are added to what the party and the orgs, only the party, or only the orgs already get.
 * 'old': a server from before gear.
 */
export type PartyLine = 'all' | 'gear' | 'gear-party' | 'gear-orgs' | 'old';
export const PARTY_LINE_TEXT: Record<PartyLine, string> = {
  all: 'Your party can see your health, ship, location and contracts; your party and orgs, your gear and injuries.',
  gear: 'Your party and orgs can now see your gear and injuries.',
  'gear-party': 'Your party can now see your gear and injuries.',
  'gear-orgs': 'Your orgs can now see your gear and injuries.',
  old: PARTY_NOTICE_TEXT,
};
export function partyLine(s: { partyNoticeDue?: boolean; gearNoticeDue?: boolean; gearOrgNoticeDue?: boolean }): PartyLine | null {
  const party = s.gearNoticeDue === true;
  const orgs = s.gearOrgNoticeDue === true;
  // names only who gets it: somebody who shares nothing with the party is not told the party sees their gear
  if (party || orgs) return s.partyNoticeDue === true ? 'all' : party && orgs ? 'gear' : party ? 'gear-party' : 'gear-orgs';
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
/**
 * The line that names everything the in-game party gets (GET me/sharing: partyAllNoticeDue; absent from an older
 * server, then the lines above apply). 'new': never chose. 'more': everybody else, who is told only what is new for
 * them. `orgs`: gear starts for their orgs at the same time, so the line names it. No body cam here: never a default.
 */
export type EverythingLine = { kind: 'new' | 'more'; text: string; orgs: boolean };
type Side = { party?: boolean };
/** `partyAllItems`: what the line turns on, as the server says (absent: every item the party does not have). */
type DueSharing = Parameters<typeof noticeToOffer>[0] & { partyAllNoticeDue?: boolean; partyAllItems?: string[]; location?: Side; contracts?: Side; status?: Side; spending?: Side; gear?: Side };

const listed = (words: string[]) => (words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`);
const NEW_FOR_PARTY = [['location', 'location'], ['contracts', 'contracts'], ['status', 'ship and health events'], ['spending', 'spending']] as const;

export function everythingLine(s: DueSharing): EverythingLine | null {
  const orgs = s.gearOrgNoticeDue === true && !!s.telemetry?.orgs.length;
  if (s.partyNoticeDue === true) {
    const text = orgs
      ? 'Your party can see your health, ship, location, contracts and spending; your party and orgs, your gear and injuries.'
      : 'Your party can see your health, ship, location, contracts, spending, gear and injuries.';
    return { kind: 'new', text, orgs };
  }
  const turnsOn = (k: 'location' | 'contracts' | 'status' | 'spending' | 'gear') => (s.partyAllItems ? s.partyAllItems.includes(k) : s[k]?.party === false);
  const gear = turnsOn('gear');
  const words: string[] = NEW_FOR_PARTY.filter(([k]) => turnsOn(k)).map(([, word]) => word);
  if (gear && !orgs) words.push('gear', 'injuries');
  const own = words.length ? `Your party can now also see your ${listed(words)}` : '';
  const audience = gear ? 'your party and orgs' : 'your orgs';
  if (!orgs) return own ? { kind: 'more', text: `${own}.`, orgs } : null;
  const text = own ? `${own}; ${audience}, your gear and injuries.` : `${audience[0].toUpperCase()}${audience.slice(1)} can now see your gear and injuries.`;
  return { kind: 'more', text, orgs };
}

/** What to put up: a kind of line from before, or the everything-line with its own text. */
export type Offer = PartyLine | EverythingLine;
export const offerText = (o: Offer): string => (typeof o === 'string' ? PARTY_LINE_TEXT[o] : o.text);
/** The everything-line needs a party; without one, or from an older server, the rules of noticeToOffer. */
export function offerFor(s: DueSharing, inParty: boolean): Offer | null {
  // nothing left to name: no line at all, rather than an older one
  return inParty && s.partyAllNoticeDue === true ? everythingLine(s) : noticeToOffer(s, inParty);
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
/** After a line that named no orgs: the answer speaks of none. */
export const NOTHING_FOR_PARTY_TEXT = 'Nothing is shared with your party.';
export const CAM_ONLY_TEXT = 'Only your body cam is still shared with your party.';
export const CAM_ONLY_ORGS_TEXT = 'Only your body cam is still shared with your party, and your orgs do not see your gear.';
export const GEAR_DECLINE = { gear: { orgs: [] as string[], party: false } };
export const GEAR_DECLINED_TEXT = 'Your party and orgs do not see your gear and injuries.';
const DECLINES = {
  gear: { patch: GEAR_DECLINE, text: GEAR_DECLINED_TEXT },
  'gear-party': { patch: { gear: { party: false } }, text: 'Your party does not see your gear and injuries.' },
  'gear-orgs': { patch: { gear: { orgs: [] as string[] } }, text: 'Your orgs do not see your gear and injuries.' },
};
export const declineFor = (line: PartyLine): { patch: object; text: string } =>
  line === 'all' ? { patch: PARTY_DECLINE, text: PARTY_DECLINED_TEXT } : line === 'old' ? { patch: PARTY_DECLINE, text: NOTHING_FOR_PARTY_TEXT } : DECLINES[line];

/**
 * "Don't share", whichever line was up. `answer`: tell the server it was declined (POST party-notice
 * {partyAll: true, decline: true}), before `patch` is saved (PUT me/sharing; null: nothing to save).
 */
function steps(o: Offer): { answer: boolean; patch: object | null; text: string } {
  if (typeof o === 'string') return { answer: false, ...declineFor(o) };
  // never chose: the whole party goes off, purchases too
  if (o.kind === 'new') {
    const { gear: _orgsToo, ...party } = PARTY_DECLINE;
    // no org was named: its gear stays undecided (the party's goes off with the answer and with telemetry)
    return o.orgs ? { answer: true, patch: { ...PARTY_DECLINE, spending: { party: false } }, text: PARTY_DECLINED_TEXT } : { answer: true, patch: { ...party, spending: { party: false } }, text: NOTHING_FOR_PARTY_TEXT };
  }
  // had a choice: the answer keeps the party as it was; gear the line named for the orgs has to stay off too
  return { answer: true, patch: o.orgs ? { gear: { orgs: [] } } : null, text: o.orgs ? 'Nothing new is shared with your party or your orgs.' : 'Nothing new is shared with your party.' };
}

/**
 * The steps, with words that are true. The body cam is no part of any line and stays as it is, also for somebody who
 * counts as brand new (it is not a sharing choice). `partyCam`: it is on for the party; then "nothing" would be false.
 */
export function declineSteps(o: Offer, partyCam = false): { answer: boolean; patch: object | null; text: string } {
  const d = steps(o);
  if (!partyCam) return d;
  if (d.text === NOTHING_FOR_PARTY_TEXT) return { ...d, text: CAM_ONLY_TEXT };
  return d.text === PARTY_DECLINED_TEXT ? { ...d, text: CAM_ONLY_ORGS_TEXT } : d;
}

/** 'retry': not certain it arrived, send it again. 'stop': sending again cannot help (signed out, another account). */
export type Sent = 'ok' | 'retry' | 'stop';
const RETRY_MS = [1000, 2000, 5000, 10_000];

/** Sends all at once, then only what failed again, until everything has arrived (true) or one cannot (false). */
export async function untilSaved(sends: Array<() => Promise<Sent>>, wait: (ms: number) => Promise<void>): Promise<boolean> {
  let left = sends;
  for (let n = 0; ; n++) {
    const got = await Promise.all(left.map((send) => send()));
    if (got.includes('stop')) return false;
    left = left.filter((_, k) => got[k] !== 'ok');
    if (!left.length) return true;
    await wait(RETRY_MS[Math.min(n, RETRY_MS.length - 1)]);
  }
}

/** The overlay shows the party while in one, otherwise the org, unless the player picked one. */
export function overlaySource(picked: 'org' | 'party' | null, inParty: boolean): 'org' | 'party' {
  return picked ?? (inParty ? 'party' : 'org');
}

/** A reply to `overlay_party`: is this the party from the game? */
export const isGameParty = (party: unknown): boolean => !!party && typeof party === 'object' && (party as { source?: unknown }).source === 'game';
