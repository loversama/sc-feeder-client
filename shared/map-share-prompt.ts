/**
 * The one-time question "Show your location and quantum jumps to your org mates on the VOIDLOG map?". Pure rules.
 *
 *  - asked when the player's telemetry is live, they are in an org, and they share "Location and travel" with
 *    no org yet (the party has its own line, shared/party-default.ts);
 *  - "Choose…" opens the Sharing page on that setting and the question is never asked again;
 *  - "Not now": not again for 7 days; after a second "Not now", never again;
 *  - it never turns anything on by itself.
 */
export type MapSharePromptState = { notNow: number; nextAt: number; chosen: boolean };
export type MapSharePromptAnswer = 'choose' | 'later';
/** What the question needs to know about the player's sharing (from the Sharing settings). */
export type MapSharePromptSharing = { availableOrgs: string[]; location: { orgs: string[]; party: boolean } };

export const MAP_SHARE_PROMPT_LATER_MS = 7 * 24 * 3600_000;
export const MAP_SHARE_PROMPT_MAX_NOT_NOW = 2;
export const emptyMapSharePromptState = (): MapSharePromptState => ({ notNow: 0, nextAt: 0, chosen: false });

/** A stored value of any shape: anything unreadable is treated as "never asked". */
export function readMapSharePromptState(raw: unknown): MapSharePromptState {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);
  return { notNow: n(r.notNow), nextAt: n(r.nextAt), chosen: r.chosen === true };
}

/** Ask now? `sharing` null = not known (signed out, server unreachable): then never. */
export function mapSharePromptDue(state: MapSharePromptState, sharing: MapSharePromptSharing | null, now: number): boolean {
  if (state.chosen || state.notNow >= MAP_SHARE_PROMPT_MAX_NOT_NOW || now < state.nextAt) return false;
  if (!sharing || !sharing.availableOrgs.length) return false;
  return sharing.location.orgs.length === 0;
}

export function answerMapSharePrompt(state: MapSharePromptState, answer: MapSharePromptAnswer, now: number): MapSharePromptState {
  if (answer === 'choose') return { ...state, chosen: true };
  return { ...state, notNow: state.notNow + 1, nextAt: now + MAP_SHARE_PROMPT_LATER_MS };
}

/** The parts of the Sharing settings the map rule reads. */
export type MapShareSettings = { telemetry: { all: boolean; orgs: string[]; party: boolean }; location: { orgs: string[]; party: boolean } };

/**
 * Whether this player's telemetry position and quantum trips go to the server for the star map: some org or party
 * has "Location and travel" ticked (off until the player ticks it) AND gets their live telemetry ("all" counts).
 * The server checks the same rule per org and party (sharesLocationTelemetry in starmap.service.ts).
 */
export function sharesLocationTelemetry(s: MapShareSettings | null | undefined): boolean {
  if (!s) return false;
  const tele = s.telemetry;
  return s.location.orgs.some((t) => tele.all || tele.orgs.includes(t)) || (s.location.party && (tele.all || tele.party));
}

/** Which window shows the offered question: the feed; the big window only while the feed isn't open. */
export const mapSharePromptIn = (where: 'feed' | 'big', offered: boolean, feedOpen: boolean): boolean => offered && (where === 'feed' || !feedOpen);
