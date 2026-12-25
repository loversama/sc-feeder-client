/**
 * The party section of the overlay: the server's party (members with VOIDLOG) put together with what the player's
 * own log names, and what of the orgs below belongs up here (nobody is listed twice, one ship is drawn once).
 * Pure, unit-tested in test/overlay.
 */
import type { OverlayMember, OverlayRoster } from './overlay-resolve';
import type { OverlaySectionState } from './overlay-sections';
import type { LogParty } from './log-party';

/** How long "X joined" / "X left" stays. */
export const NOTICE_MS = 6000;
/** A line older than this was read late (app just started, log read again): no notice. */
const LATE_MS = 30_000;

export type PartyNoticeLine = { id: number; kind: 'joined' | 'left'; name: string; until: number };
export type PartyView = {
  /** Members with telemetry (the player too), as the server's roster has them. */
  roster: OverlayRoster | null;
  /** Members without telemetry, by name. Why they have none is not said. */
  quiet: { key: string; name: string }[];
  /** Members the game marks but the log does not name and the server does not list. */
  more: number;
  notices: PartyNoticeLine[];
  /** How many are in the party, the player included. */
  size: number;
  /** Your member id in `roster` (the "You" row). */
  selfId: string | null;
  /** Per org section (`org:<tag>`), the member ids shown or named here: not listed again below. */
  taken: Record<string, string[]>;
};

/**
 * null = nothing to show (not in a party). `shown` remembers when each notice was first put up (kept by the caller),
 * so a notice runs its full time from the moment it is seen.
 */
export function partyView(
  server: OverlaySectionState | null,
  log: LogParty | null,
  orgs: OverlaySectionState[],
  now: number,
  shown: Map<number, number> = new Map(),
): PartyView | null {
  const gone = new Set(log?.left ?? []);
  const low = (name: string) => name.toLowerCase();
  const members = (server?.roster?.members ?? []).filter((m) => m.userId === server?.selfId || !gone.has(low(m.name)));
  const selfId = server?.selfId ?? 'self';
  /** An org row's viewer-scoped id (same for one person in every room), else its name. */
  const who = (s: OverlaySectionState, m: OverlayMember) => s.vids?.[m.userId] ?? low(m.name);
  const orgRows = orgs.flatMap((sec) => (sec.roster?.members ?? []).map((m) => ({ sec, m })));
  const listed = new Set<string>();
  const vids = new Set<string>();
  const quiet: PartyView['quiet'] = [];
  const carded: OverlayMember[] = [];
  const ships = new Map((server?.roster?.ships ?? []).map((s) => [s.key, s]));
  const takeShip = (sec: OverlaySectionState, key: string | null) => {
    const ship = key ? sec.roster?.ships.find((s) => s.key === key) : undefined;
    if (ship && !ships.has(ship.key)) ships.set(ship.key, ship);
  };
  // Somebody without telemetry for the party may share it with an org: that card moves up, instead of a name here and
  // a card below.
  const fromOrg = (is: (s: OverlaySectionState, m: OverlayMember) => boolean, userId: string): boolean => {
    const found = orgRows.find(({ sec, m }) => m.status !== 'offline' && is(sec, m));
    if (!found) return false;
    carded.push({ ...found.m, userId });
    takeShip(found.sec, found.m.shipKey);
    return true;
  };
  const isYou = (s: OverlaySectionState, m: OverlayMember) => m.userId === s.selfId;

  for (const m of members) {
    const vid = server?.vids?.[m.userId];
    if (vid) vids.add(vid);
    listed.add(low(m.name));
    const you = m.userId === server?.selfId;
    if (m.status !== 'offline') carded.push(m);
    else if (!fromOrg((s, o) => (you ? isYou(s, o) : (!!vid && s.vids?.[o.userId] === vid) || low(o.name) === low(m.name)), m.userId) && !you) quiet.push({ key: m.userId, name: m.name });
  }
  for (const name of log?.names ?? []) {
    const key = low(name);
    if (listed.has(key)) continue;
    listed.add(key);
    if (!fromOrg((_s, o) => low(o.name) === key, `org:${key}`)) quiet.push({ key: `log:${key}`, name });
  }
  // You are in the party: the server's card above, else your own card out of an org.
  if (!server) fromOrg(isYou, selfId);

  const others = quiet.length + carded.filter((m) => m.userId !== selfId).length;
  const more = Math.max(0, (log?.marked ?? 0) - others);

  const inParty = (s: OverlaySectionState, m: OverlayMember) => isYou(s, m) || listed.has(low(m.name)) || (!!s.vids?.[m.userId] && vids.has(s.vids[m.userId]));
  // One ship = one ship: an org mate aboard a party member's ship is drawn with them, not in a second box below.
  const aboard = new Set(carded.flatMap((m) => (m.shipKey && ships.has(m.shipKey) ? [m.shipKey] : [])));
  const mates = new Set<string>();
  for (const { sec, m } of orgRows) {
    if (inParty(sec, m) || m.status === 'offline' || !m.shipKey || !aboard.has(m.shipKey) || mates.has(who(sec, m))) continue;
    mates.add(who(sec, m));
    carded.push({ ...m, userId: `org:${sec.source.id}:${m.userId}` });
  }
  const taken: PartyView['taken'] = {};
  for (const { sec, m } of orgRows) {
    if (inParty(sec, m) || mates.has(who(sec, m))) (taken[`org:${sec.source.id}`] ??= []).push(m.userId);
  }

  const notices: PartyNoticeLine[] = [];
  for (const e of log?.events ?? []) {
    let since = shown.get(e.id);
    if (since === undefined) shown.set(e.id, (since = now - e.at > LATE_MS ? -Infinity : now));
    if (now < since + NOTICE_MS) notices.push({ id: e.id, kind: e.kind, name: e.name, until: since + NOTICE_MS });
  }
  if (!others && !more && !notices.length) return null;
  // somebody who joined and left again within the time: only the newest word
  const latest = [...new Map(notices.map((n) => [low(n.name), n])).values()];
  quiet.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  const roster: OverlayRoster | null = carded.length
    ? { scope: 'party', id: server?.source.id ?? 'log', generatedAt: server?.roster?.generatedAt ?? '', members: carded, ships: [...ships.values()] }
    : null;
  return { roster, quiet, more, notices: latest.slice(-8), size: 1 + others + more, selfId, taken };
}
