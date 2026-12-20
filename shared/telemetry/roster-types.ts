/**
 * The Org and Party views of the Telemetry page (electron/modules/telemetry/page-roster.ts -> RosterPanel.vue).
 * Only what the server already lets this player see; nobody is added and nothing is guessed.
 */
export type RosterKind = 'org' | 'party';

export type RosterPerson = {
  /** List key. For the org also the id that opens their telemetry. */
  id: string;
  name: string;
  /** Their telemetry can be opened (org boards). The party list has no id that leads to it. */
  canOpen: boolean;
  /** false = not live, or not sharing: the party list does not say which. */
  live: boolean;
  condition: 'ok' | 'downed' | 'dead';
  /** 'In ship' | 'On foot' | 'EVA' | ... */
  status: string;
  ship: string;
  role: string;
  health: number | null;
  oxygen: number | null;
  heartRate: number | null;
  hull: number | null;
  shields: number | null;
  signal: 'ok' | 'warn' | 'lost';
};

export type RosterStatus =
  | 'loading'
  | 'ready'
  | 'signed-out'
  /** Not a verified member of any org. */
  | 'no-orgs'
  /** The org refused (no longer a verified member). */
  | 'no-access'
  | 'no-party'
  /** No answer at all. */
  | 'offline'
  /** It answered with an HTTP error (`httpStatus`). */
  | 'server-error';

export type Roster = {
  kind: RosterKind;
  status: RosterStatus;
  httpStatus?: number;
  /** Org: the player's orgs, for the picker. */
  orgs: { tag: string; name: string }[];
  /** Org: the one shown. */
  tag: string;
  /** Org or party name. */
  title: string;
  people: RosterPerson[];
  /** The last update did not come; `people` is from before. */
  stale: boolean;
};

const LOST: Record<RosterKind, string> = { org: 'Your org mates show again once it is back.', party: 'Your party shows again once it is back.' };

/** What the view says when there is nobody to show; '' = show the people. */
export function rosterMessage(r: Roster | null, kind: RosterKind): string {
  switch (r?.status) {
    case undefined:
    case 'loading':
      return kind === 'org' ? 'Looking for your org mates…' : 'Looking for your party…';
    case 'signed-out':
      return kind === 'org' ? 'Sign in to see the org mates who share their telemetry with you.' : 'Sign in to see your party.';
    case 'no-orgs':
      return 'You are not a verified member of an org yet. Verify your org membership on voidlog.gg to see your org mates here.';
    case 'no-access':
      return 'Only verified members of this org can see who is live.';
    case 'no-party':
      return 'You are not in a party. Create or join one on voidlog.gg and its members show here.';
    case 'offline':
      return r!.people.length ? '' : `No connection to VOIDLOG.GG. ${LOST[kind]}`;
    case 'server-error':
      return r!.people.length ? '' : `VOIDLOG.GG answered with an error${(r!.httpStatus ?? 0) >= 400 ? ` (${r!.httpStatus})` : ''}. Trying again every few seconds.`;
    default:
      if (r!.people.length) return '';
      return kind === 'org' ? 'Nobody else in this org is sharing their telemetry right now.' : 'Nobody else is in your party yet.';
  }
}
