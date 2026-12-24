/**
 * The party section of the overlay: the server's party (members with VOIDLOG) put together with what the player's
 * own log names. Pure, unit-tested in test/overlay.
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
  /** Lower-cased names listed here: not listed again in an org below. */
  listed: string[];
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
  const selfId = server?.selfId ?? null;
  const members = (server?.roster?.members ?? []).filter((m) => m.userId === selfId || !gone.has(m.name.toLowerCase()));
  const listed = new Set(members.map((m) => m.name.toLowerCase()));
  const quiet: PartyView['quiet'] = [];
  const carded: OverlayMember[] = [];
  const orgMembers = orgs.flatMap((s) => s.roster?.members ?? []);
  // Somebody without telemetry for the party may share it with an org: that card moves up, instead of a name here and
  // a card below.
  const fromOrg = (name: string, userId: string): boolean => {
    const card = orgMembers.find((m) => m.status !== 'offline' && m.name.toLowerCase() === name.toLowerCase());
    if (card) carded.push({ ...card, userId, shipKey: null });
    return !!card;
  };
  for (const m of members) {
    if (m.status !== 'offline') carded.push(m);
    else if (!fromOrg(m.name, m.userId) && m.userId !== selfId) quiet.push({ key: m.userId, name: m.name });
  }
  for (const name of log?.names ?? []) {
    const key = name.toLowerCase();
    if (listed.has(key)) continue;
    listed.add(key);
    if (!fromOrg(name, `org:${key}`)) quiet.push({ key: `log:${key}`, name });
  }
  const others = quiet.length + carded.filter((m) => m.userId !== selfId).length;
  const more = Math.max(0, (log?.marked ?? 0) - others);

  const notices: PartyNoticeLine[] = [];
  for (const e of log?.events ?? []) {
    let since = shown.get(e.id);
    if (since === undefined) shown.set(e.id, (since = now - e.at > LATE_MS ? -Infinity : now));
    if (now < since + NOTICE_MS) notices.push({ id: e.id, kind: e.kind, name: e.name, until: since + NOTICE_MS });
  }
  if (!others && !more && !notices.length) return null;
  quiet.sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  const roster: OverlayRoster | null = carded.length
    ? { scope: 'party', id: server?.source.id ?? 'log', generatedAt: server?.roster?.generatedAt ?? '', members: carded, ships: server?.roster?.ships ?? [] }
    : null;
  return { roster, quiet, more, notices: notices.slice(-4), size: 1 + others + more, listed: [...listed] };
}
