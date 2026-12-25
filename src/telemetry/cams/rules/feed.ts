/**
 * Live data of one wall, over the site's own socket. No Vue in here, so it can be tested with a fake socket.
 *
 * Org: the org's live board. A person is shown only while the server lists them for this viewer: the board and
 * `telemetryBoardShips` name everybody it lists, so whoever stops sharing leaves with the next list (2 s).
 * Party: `subscribe_party_board` says who is there and the basics. Members who share live telemetry with the party are
 * on its board as well (`full`, asked for by the page): their row then shows everything. Whoever leaves the board falls
 * back to the basics, whoever leaves the list is gone.
 * Contracts: live snapshots carry none. An org says who shares one in `telemetryBoardContracts`; a party's own
 * board rows carry them.
 */
import { buildRow, type BoardEvent, type Live, type Row } from '../../../../shared/telemetry/live-model';
import { shipKeysOf, type ShipKeys } from './board-ships';
import { fromRoster, fromRow, rowFromRoster, type Person, type Roster } from './room';
import type { MapPerson } from './map';
import type { Extra, Mate } from './tiles';

export type Source = { kind: 'party' } | { kind: 'org'; tag: string };
export type SocketLike = { connected: boolean; emit: (ev: string, ...a: any[]) => unknown; on: (ev: string, fn: any) => unknown; off: (ev: string, fn: any) => unknown };
/** none: there is no party. denied: this org's board is not for this viewer. */
export type FeedStatus = 'connecting' | 'live' | 'none' | 'denied';
/** What somebody shares about the contract they track. */
export type Contract = { name: string; organization?: string; objective?: string };
/** A row of a board: `position` only on a party's, and only from members who share their location. */
export type BoardRow = Live & { contract?: Contract; position?: MapPerson['position']; lastShip?: unknown };
export type PartyBoard = { generatedAt: string; players: BoardRow[]; timeline?: BoardEvent[] };
export type FeedView = { status: FeedStatus; mates: Mate[]; /** Who sits in one ship. */ keys: ShipKeys };

/** No data for this long while the server still lists them: their connection is gone. */
export const LOST_MS = 30_000;
/** The server forgets a person 60 s after their last data. */
export const GONE_MS = 75_000;
/** Our own connection may blink this long before the room says so. */
export const LINK_MS = 6_000;
/** Ask again when the server did not answer. */
const RETRY_MS = 10_000;

/** Somebody's state also depends on the time (a fall is forgotten after a while): look again this often. */
const AGAIN_MS = 10_000;

type Entry = { live: BoardRow; seen: number };
type Kept = { from: unknown; events: unknown; lost: boolean; at: number; said: string; extra: string; mate: Mate };

export function commandFeed(socket: SocketLike, source: Source, now: () => number = Date.now) {
  let status: FeedStatus = 'connecting';
  let players = new Map<string, Entry>();
  let listed = new Set<string>();
  let events: BoardEvent[] = [];
  let roster: Roster | null = null;
  let keys: ShipKeys = {};
  /** The ship each person on foot got out of, as the newest answer says. */
  let lastShips: Record<string, unknown> = {};
  /** Who shares which contract with this board: kept apart from the rows, which every snapshot replaces. */
  let contracts: Record<string, Contract> = {};
  /** An org's server sends them by message: what the board's rows say no longer counts. An older server never does. */
  let told = false;
  const contractsOf = (rows: BoardRow[] = []) => Object.fromEntries(rows.flatMap((p) => (p.contract ? [[p.userId, p.contract] as const] : [])));
  const shipsOf = (rows: BoardRow[] = []) => Object.fromEntries(rows.flatMap((p) => (p.lastShip ? [[p.userId, p.lastShip] as const] : [])));
  let selfId: string | null = null;
  /** The last answer per person: the same object again while nothing about them changed, so nothing is drawn twice. */
  const kept = new Map<string, Kept>();
  let asked = 0;
  let turn = 0;
  let downSince: number | null = socket.connected ? null : now();
  const tag = source.kind === 'org' ? source.tag.toUpperCase() : '';

  const mine = (m: any) => m?.scope === 'org' && m.tag === tag;
  const onBoard = (r: any) => {
    // A refusal carries the tag only when it comes later, from the server's own check.
    if (r?.scope !== 'org' || (r.tag && r.tag !== tag)) return;
    if (!r.ok || !r.board) {
      status = 'denied';
      keys = {};
      players = new Map();
      lastShips = {};
      contracts = {};
      told = false;
      return;
    }
    if (!told) contracts = contractsOf(r.board.players);
    players = entries(r.board);
    listed = new Set(players.keys());
    keys = shipKeysOf(r.board.players ?? []);
    lastShips = shipsOf(r.board.players);
    events = r.board.timeline ?? [];
    status = 'live';
  };
  const onUpdate = (u: any) => {
    if (status !== 'live' || !u?.userId) return;
    // Kept even when the person is not listed yet: a newcomer's data can come before the list that names them.
    if (u.kind === 'snapshot' && u.live) {
      // Every snapshot says all of it: one without gear means it is not shared with this board (any more).
      players.set(u.userId, { live: u.live, seen: now() });
      // Aboard again: nothing was left.
      if ((u.live.snapshot as any)?.vehicle) delete lastShips[u.userId];
    }
    else if (u.kind === 'events' && u.events?.length) events = [...[...u.events].reverse().map((e: BoardEvent) => ({ ...e, userId: u.userId })), ...events].slice(0, 100);
  };
  const onShips = (u: any) => {
    if (!mine(u) || !u.ships) return;
    keys = u.ships;
    // Left out when there are none: whatever was there is gone.
    lastShips = u.lastShips ?? {};
    listed = new Set(Object.keys(u.ships));
    for (const id of players.keys()) if (!listed.has(id)) players.delete(id);
    if (!told) for (const id of Object.keys(contracts)) if (!listed.has(id)) delete contracts[id];
  };
  /** Always the whole set of this board. `unknown`: the server could not look, so none is shown until it can. */
  const onContracts = (m: any) => {
    if (!mine(m) || !(m.unknown || m.contracts)) return;
    told = true;
    contracts = m.unknown ? {} : m.contracts;
  };
  const onRoster = (r: Roster) => {
    if (status === 'live') roster = r;
  };
  const noParty = () => {
    status = 'none';
    roster = null;
    players = new Map();
    events = [];
    lastShips = {};
    contracts = {};
    told = false;
  };
  const onParty = (p: unknown) => {
    if (p !== null) return;
    noParty();
    ask(); // they may be in another one
  };
  const onDisconnect = () => (downSince ??= now());

  /** Connected again, maybe to an older server: its board counts until a message says otherwise. */
  const onConnect = () => {
    told = false;
    ask();
  };

  function ask() {
    asked = now();
    downSince = socket.connected ? null : (downSince ?? now());
    if (!socket.connected) return;
    if (source.kind === 'org') return void socket.emit('subscribe_telemetry_board', { scope: 'org', tag });
    const my = ++turn;
    socket.emit('subscribe_party_board', (a: any) => {
      if (my !== turn) return;
      if (a?.ok && a.roster) {
        roster = a.roster;
        selfId = typeof a.selfId === 'string' ? a.selfId : null;
        status = 'live';
      } else if (a?.error === 'no-party') noParty();
    });
  }

  /** Entries of a board. Ages come from the server's own two times; this PC's clock may be wrong. */
  const entries = (board: { generatedAt: string; players?: BoardRow[] }) => {
    const at = Date.parse(board.generatedAt);
    const age = (p: Live) => Math.max(0, (Number.isFinite(at) ? at - Date.parse(p.receivedAt) : 0) || 0);
    return new Map((board.players ?? []).map((p) => [p.userId, { live: p, seen: now() - age(p) }]));
  };

  const on: Array<[string, any]> = [['connect', onConnect], ['disconnect', onDisconnect]];
  if (source.kind === 'org') on.push(['telemetryBoard', onBoard], ['telemetryBoardUpdate', onUpdate], ['telemetryBoardShips', onShips], ['telemetryBoardContracts', onContracts]);
  else on.push(['overlay_roster', onRoster], ['overlay_party', onParty], ['overlay_party_available', ask]);
  for (const [ev, fn] of on) socket.on(ev, fn);
  ask();

  /** What this person shares of their contract with this board. */
  function contractOf(id: string): Contract | undefined {
    if (source.kind === 'org') return listed.has(id) ? contracts[id] : undefined;
    if (!roster?.members.some((m) => m.userId === id)) return undefined;
    // Said only with the board: not kept once that stops coming.
    const e = players.get(id);
    return told || (e && now() - e.seen <= LOST_MS) ? contracts[id] : undefined;
  }

  /** `aboard`: the ship keys of everybody listed now. */
  function extraOf(id: string): Extra {
    const lastShip = lastShips[id] as { shipKey?: unknown } | undefined;
    const gear = players.get(id)?.live.gear;
    const live = !!lastShip?.shipKey && Object.entries(keys).some(([other, key]) => other !== id && key === lastShip.shipKey);
    const contract = contractOf(id);
    return { ...(lastShip ? { lastShip, live } : {}), ...(gear ? { gear } : {}), ...(contract ? { contract } : {}) };
  }

  function mateOf(id: string, from: unknown, lost: boolean, t: number, make: () => { row: Row; person: Person }): Mate {
    const k = kept.get(id);
    const extra = extraOf(id);
    const also = JSON.stringify(extra);
    if (k && k.from === from && k.events === events && k.lost === lost && k.extra === also && t - k.at < AGAIN_MS) return k.mate;
    const mate: Mate = { ...make(), extra };
    const said = JSON.stringify([{ ...mate.row, live: null }, mate.person, extra]);
    const same = k?.said === said;
    kept.set(id, { from, events, lost, at: t, said, extra: also, mate: same ? k!.mate : mate });
    return same ? k!.mate : mate;
  }

  return {
    /** This org's board has that person. */
    has: (id: string): boolean => source.kind === 'org' && status === 'live' && listed.has(id) && players.has(id),
    /** What happened to one person, the newest first. */
    events: (id: string): BoardEvent[] => events.filter((e) => e.userId === id),
    contract: (id: string): Contract | null => contractOf(id) ?? null,
    /** The party's board, as asked for by the page. null: there is none, only the basics. */
    full(board: PartyBoard | null) {
      if (source.kind !== 'party' || (board && status !== 'live')) return;
      players = board ? entries(board) : new Map();
      lastShips = shipsOf(board?.players);
      if (!told) contracts = contractsOf(board?.players);
      events = board?.timeline ?? [];
    },
    /** Where the party's members are, for those who share it. */
    positions: (): MapPerson[] => (roster?.members ?? []).flatMap((m) => {
      const position = players.get(m.userId)?.live.position;
      return position ? [{ id: m.userId, name: m.name, via: [], position }] : [];
    }),
    /** The viewer's own id in a party. */
    self: () => selfId,
    /** The room now. Called a few times a second at most; everything that arrived in between is one picture. */
    read(): FeedView {
      const t = now();
      if (socket.connected && status === 'connecting' && t - asked > RETRY_MS) ask();
      const cut = downSince !== null && t - downSince > LINK_MS;
      const mates: Mate[] = [];
      if (source.kind === 'party') {
        for (const m of roster?.members ?? []) {
          const [person] = fromRoster({ ...roster!, members: [m] }, cut);
          const e = players.get(m.userId);
          if (person && e && t - e.seen <= LOST_MS)
            mates.push(mateOf(m.userId, e.live, cut, t, () => {
              const row = { ...buildRow(e.live, { now: t, events }), name: m.name };
              return { row, person: fromRow(row, cut) };
            }));
          else if (person) mates.push(mateOf(m.userId, roster, cut, t, () => ({ row: rowFromRoster(roster!, m, t), person, basic: true })));
        }
        return { status, mates, keys: Object.fromEntries((roster?.members ?? []).map((m) => [m.userId, m.shipKey])) };
      }
      for (const [id, e] of players) {
        const age = t - e.seen;
        if (downSince === null && age > GONE_MS) players.delete(id), kept.delete(id);
        else if (listed.has(id)) {
          const lost = cut || age > LOST_MS;
          mates.push(mateOf(id, e.live, lost, t, () => {
            const row = buildRow(e.live, { now: t, events });
            return { row, person: fromRow(row, lost) };
          }));
        }
      }
      return { status, mates, keys };
    },
    stop() {
      turn++;
      for (const [ev, fn] of on) socket.off(ev, fn);
      if (source.kind === 'org') socket.emit('unsubscribe_telemetry_board', { scope: 'org', tag });
      else socket.emit('unsubscribe_party_board');
    },
  };
}
