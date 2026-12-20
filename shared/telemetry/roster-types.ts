/**
 * The Org and Party views of the Telemetry page (electron/modules/telemetry/page-roster.ts -> RosterPanel.vue).
 * Only what the server already lets this player see; nobody is added and nothing is guessed.
 */
import { resolveOverlay, type OverlayMember, type OverlayShip } from '../overlay/overlay-resolve';

export type RosterKind = 'org' | 'party';
/** A ship somebody is in. `key` groups its crew; it is opaque and never shown or logged. */
export type RosterShip = OverlayShip;

export type RosterPerson = {
  /** List key. For the org also the id that opens their telemetry. */
  id: string;
  name: string;
  /** Their telemetry can be opened (org boards). The party list has no id that leads to it. */
  canOpen: boolean;
  /** You: listed only among the crew of a ship you share with somebody here. */
  self?: true;
  /** Org: the tags they share through, main org first; `via` is the one that opens their telemetry. */
  orgs: string[];
  via: string;
  /** false = not live, or not sharing: the party list does not say which. */
  live: boolean;
  condition: 'ok' | 'downed' | 'dead';
  /** 'In ship' | 'On foot' | 'EVA' | ... */
  status: string;
  ship: string;
  /** RosterShip.key when they are in a ship whose state we know. */
  shipKey: string | null;
  role: string;
  health: number | null;
  oxygen: number | null;
  heartRate: number | null;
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
  /** Org: the one shown; '' when `all`. */
  tag: string;
  /** Org: everybody from all the player's orgs, each once. */
  all: boolean;
  /** With `all`: orgs that did not answer this time. Their last known people stay. */
  missing: string[];
  /** Org or party name. */
  title: string;
  people: RosterPerson[];
  ships: RosterShip[];
  /** The last update did not come; `people` is from before. */
  stale: boolean;
};

export type RosterRow = { key: string; ship: RosterShip; crew: RosterPerson[] } | { key: string; ship: null; person: RosterPerson };

/** Ships with their crew first (pilot first), then everybody else by name, those not live last. Same order as the overlay. */
export function rosterRows(r: Pick<Roster, 'people' | 'ships'>): RosterRow[] {
  const by = new Map(r.people.map((p) => [p.id, p]));
  const members = r.people.map((p): OverlayMember => ({
    userId: p.id, name: p.name, status: !p.live ? 'offline' : p.condition !== 'ok' ? p.condition : p.shipKey ? 'ship' : 'foot',
    health: p.health, o2: p.oxygen, shipKey: p.shipKey, crewRole: p.role.toUpperCase().replace(/[^A-Z]/g, ''),
  }));
  return resolveOverlay({ scope: 'org', id: '', generatedAt: '', members, ships: r.ships }, null).map((row) =>
    row.kind === 'ship' ? { key: row.key, ship: row.ship, crew: row.crew.map((m) => by.get(m.userId)!) } : { key: row.key, ship: null, person: by.get(row.member.userId)! });
}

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
      return 'Join a party in game with someone who uses VOIDLOG and they show up here. An invite code on voidlog.gg works too.';
    case 'offline':
      return r!.people.length ? '' : `No connection to VOIDLOG.GG. ${LOST[kind]}`;
    case 'server-error':
      return r!.people.length ? '' : `VOIDLOG.GG answered with an error${(r!.httpStatus ?? 0) >= 400 ? ` (${r!.httpStatus})` : ''}. Trying again every few seconds.`;
    default:
      if (r!.people.length) return '';
      if (kind === 'party') return 'Nobody else is in your party yet.';
      return r!.all ? 'Nobody else in your orgs is sharing their telemetry right now.' : 'Nobody else in this org is sharing their telemetry right now.';
  }
}
