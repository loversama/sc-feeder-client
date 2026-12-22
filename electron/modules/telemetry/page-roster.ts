/**
 * Who is live in your org or party, for the Telemetry page's Org and Party views. Read-only, existing routes:
 *   GET /overlay/my-orgs and /telemetry/board/org/:tag (verified members; only people who share with that org),
 *   GET /overlay/party/me (your party's live list; only members who share with their party have values).
 * The party list names its members with ids that only the party board knows: see partyPeople.
 * In more than one org: "All" asks every org's board and lists each person once, with the orgs they share through.
 *
 * Asked only while a page shows the view. Pure: fetch, auth and timers are injected.
 */
import type { Roster, RosterKind, RosterPerson, RosterShip } from '../../../shared/telemetry/roster-types';
import { buildRow, shipNames, stripEntityId, type BoardEvent, type Live } from '../../../shared/telemetry/live-model';
import { camVitals } from '../../../shared/telemetry/bodycam-types';

export type RosterDeps = {
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  isSignedIn: () => boolean;
  selfId: () => string | null;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

export const ROSTER_MS = 5000;
const BACKOFF_MS = 60_000;
const ORGS_MS = 5 * 60_000;
/** "All" asks every org at once; with more orgs than this it asks less often, to stay well inside the server's limits. */
const ORGS_PER_ROUND = 5;
/** After a refusal the list of orgs may be out of date: ask for it again this soon. */
const ORGS_RECHECK_MS = 60_000;
const TAG = /^[A-Za-z0-9_-]{1,32}$/;

type Org = { tag: string; name: string };
type Viewer = { kind: RosterKind; wanted: string; send: (r: Roster) => void; last: Roster; timer: unknown; stopped: boolean; wait: number; /** "All": the last answer of each org */ boards: Map<string, unknown> };

const str = (x: unknown, max = 64): string => (typeof x === 'string' ? x.slice(0, max) : '');
const pct = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(100, Math.round(x))) : null);

/** PILOT -> Pilot; no role = ''. */
const roleText = (x: unknown): string => {
  const r = str(x).replace(/^ACTOR_CREW_ROLE_/i, '').replace(/_/g, ' ').trim().toLowerCase();
  return !r || r === 'none' || r === 'unspecified' ? '' : r[0].toUpperCase() + r.slice(1);
};

type Reading = { person: RosterPerson; ship: RosterShip | null; at: number };
type Listed = Pick<Roster, 'people' | 'ships'>;

/** One org's board, read. A row we cannot read is left out. */
function readBoard(body: any, tag: string, self: string | null, now: number): Reading[] {
  const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(body?.timeline) ? body.timeline : [];
  const out: Reading[] = [];
  for (const p of Array.isArray(body?.players) ? (body.players as Array<Live & { shipKey?: unknown }>) : []) {
    if (!p?.userId) continue;
    try {
      const row = buildRow(p, { now, events: timeline.filter((e) => e.userId === p.userId) });
      const v = camVitals(row);
      const s = v.condition === 'dead' ? null : row.ship;
      // The server says who shares a ship. Without its word nobody is put together: one ship per person.
      const ship = s && { key: str(p.shipKey) || `of:${p.userId}`, className: s.className, name: '', hull: s.hull, shields: s.shields, faces: s.faces };
      out.push({
        at: Date.parse(p.receivedAt) || 0, ship,
        person: {
          id: p.userId, name: str(p.username) || 'Unknown player', canOpen: p.userId !== self, ...(p.userId === self ? { self: true as const } : {}), orgs: [tag], via: tag,
          live: true, condition: v.condition, status: v.status, ship: v.ship, shipKey: ship?.key ?? null, role: v.role, health: v.health, oxygen: v.oxygen, heartRate: v.heartRate, signal: v.signal,
        },
      });
    } catch {
      /* not a row we know */
    }
  }
  return out;
}

/** Each person once, with the ships they are in. You are listed only next to somebody in the same ship. */
function list(readings: Reading[]): Listed {
  const shared = new Set(readings.filter((r) => !r.person.self && r.person.shipKey).map((r) => r.person.shipKey));
  const shown = readings.filter((r) => !r.person.self || shared.has(r.person.shipKey));
  const ships = new Map<string, Reading>();
  for (const r of shown) if (r.ship && r.at >= (ships.get(r.ship.key)?.at ?? 0)) ships.set(r.ship.key, r); // the newest reading of a ship
  return { people: shown.map((r) => r.person).sort(byName), ships: [...ships.values()].map((r) => r.ship!) };
}

/** Two readings of one person this close together, in the same kind of ship, are the same ship. */
const SAME_SHIP_MS = 30_000;

/**
 * Boards -> who to list. In several of them: once, with the newest reading, every tag they share through, and opened
 * through the first board that lists them (the caller puts those that answered first).
 * Ship keys come from each board, and two boards can key one crew differently (each sees part of it), so keys that
 * share a person are joined: one crew, one panel.
 */
export function orgPeople(boards: { tag: string; body: unknown }[], self: string | null, now: number): Listed {
  const out = new Map<string, Reading>();
  const seen: Reading[] = [];
  for (const b of boards)
    for (const r of readBoard(b.body, b.tag, self, now)) {
      seen.push(r);
      const had = out.get(r.person.id);
      if (!had) out.set(r.person.id, r);
      else if (!had.person.orgs.includes(b.tag)) {
        const best = r.at > had.at ? r : had;
        out.set(r.person.id, { ...best, person: { ...best.person, orgs: [...had.person.orgs, b.tag], via: had.person.via } });
      }
    }
  const root = new Map<string, string>();
  const find = (k: string): string => {
    const up = root.get(k) ?? k;
    if (up === k) return k;
    const top = find(up);
    root.set(k, top);
    return top;
  };
  const join = (a: string, b: string) => {
    const [x, y] = [find(a), find(b)].sort();
    if (x !== y) root.set(y, x);
  };
  const byPerson = new Map<string, Reading[]>();
  for (const r of seen) if (r.ship) byPerson.set(r.person.id, [...(byPerson.get(r.person.id) ?? []), r]);
  for (const list of byPerson.values())
    for (const a of list) for (const b of list) if (a !== b && a.ship!.className === b.ship!.className && Math.abs(a.at - b.at) <= SAME_SHIP_MS) join(a.ship!.key, b.ship!.key);
  const keyed = [...out.values()].map((r) => {
    if (!r.ship) return r;
    const key = find(r.ship.key);
    return { ...r, ship: { ...r.ship, key }, person: { ...r.person, shipKey: key } };
  });
  return list(keyed);
}

/** GET /overlay/party/me -> cards. Live members first. */
export function partyPeople(body: any): Listed {
  const self = body?.selfId ?? body?.party?.selfId;
  // In the in-game party these ids are the party board's too, so a member can be opened. Not by invite code.
  const game = body?.party?.source === 'game';
  const ships = new Map<string, any>((Array.isArray(body?.roster?.ships) ? body.roster.ships : []).map((s: any) => [s?.key, s]));
  const out: Reading[] = [];
  for (const m of Array.isArray(body?.roster?.members) ? body.roster.members : []) {
    if (typeof m?.userId !== 'string') continue;
    const live = m.status !== 'offline';
    const s = live && m.shipKey ? ships.get(m.shipKey) : undefined;
    const className = s ? stripEntityId(str(s.className) || str(s.name, 96)) : '';
    out.push({
      at: 0,
      ship: s ? { key: m.shipKey, className, name: '', hull: pct(s.hull), shields: pct(s.shields), faces: (Array.isArray(s.faces) ? s.faces.slice(0, 8) : []).map((f: unknown) => pct(f) ?? 0) } : null,
      person: {
        id: m.userId, name: str(m.name) || 'Unknown player', canOpen: game && live && m.userId !== self, ...(m.userId === self ? { self: true as const } : {}), orgs: [], via: '', live,
        condition: m.status === 'dead' || m.status === 'downed' ? m.status : 'ok',
        status: m.status === 'ship' ? 'In ship' : m.status === 'foot' ? 'On foot' : '',
        ship: s ? shipNames(className, '').model : '', shipKey: s ? m.shipKey : null, role: s ? roleText(m.crewRole) : '',
        health: pct(m.health), oxygen: pct(m.o2), heartRate: null, signal: 'ok',
      },
    });
  }
  const r = list(out);
  return { ...r, people: r.people.sort((a, b) => Number(b.live) - Number(a.live) || byName(a, b)) };
}

const boardPath = (tag: string) => `/telemetry/board/org/${encodeURIComponent(tag)}`;
const byName = (a: RosterPerson, b: RosterPerson) => a.name.localeCompare(b.name);
const blank = (kind: RosterKind, status: Roster['status'] = 'loading'): Roster => ({ kind, status, orgs: [], tag: '', all: false, missing: [], title: '', people: [], ships: [], stale: false });

export class TelemetryRoster {
  #d: Required<RosterDeps>;
  #viewers = new Map<number, Viewer>();
  #orgs: { at: number; list: Org[] } | null = null;

  constructor(d: RosterDeps) {
    this.#d = { now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout), ...d };
  }

  /** A page shows the view: the list at once, then every few seconds. `tag` = the org picked ('' = all of them). */
  show(id: number, kind: RosterKind, tag: string, send: (r: Roster) => void): void {
    this.hide(id);
    const v: Viewer = { kind, wanted: TAG.test(tag) ? tag : '', send, last: blank(kind), timer: null, stopped: false, wait: ROSTER_MS, boards: new Map() };
    this.#viewers.set(id, v);
    send(v.last);
    void this.#poll(v);
  }

  hide(id: number): void {
    const v = this.#viewers.get(id);
    if (!v) return;
    v.stopped = true;
    if (v.timer) this.#d.clearTimer(v.timer);
    this.#viewers.delete(id);
  }

  /** Signed out or another account: nothing of the old list stays, and open views ask again. */
  reset(): void {
    this.#orgs = null;
    for (const [id, v] of [...this.#viewers]) this.show(id, v.kind, v.wanted, v.send);
  }

  async #poll(v: Viewer): Promise<void> {
    v.wait = ROSTER_MS;
    const next = !this.#d.isSignedIn() ? blank(v.kind, 'signed-out') : await (v.kind === 'org' ? this.#org(v) : this.#party(v));
    if (v.stopped) return;
    if (next.httpStatus === 429) v.wait = BACKOFF_MS;
    v.last = next;
    v.send(next);
    v.timer = this.#d.setTimer(() => void this.#poll(v), v.wait);
  }

  /** The update did not come (0 = no answer): the last people stay, marked as old. */
  #failed(v: Viewer, status: number, orgs = v.last.orgs): Roster {
    if (status === 401) return blank(v.kind, 'signed-out');
    return { ...v.last, orgs, status: status ? 'server-error' : 'offline', stale: v.last.people.length > 0, ...(status ? { httpStatus: status } : { httpStatus: undefined }) };
  }

  async #org(v: Viewer): Promise<Roster> {
    const orgs = await this.#orgList();
    if (typeof orgs === 'number') return this.#failed(v, orgs);
    if (!orgs.length) return blank('org', 'no-orgs');
    const org = orgs.find((o) => o.tag === v.wanted) ?? (orgs.length === 1 ? orgs[0] : null);
    if (!org) return this.#all(v, orgs);
    const r = await this.#d.get(boardPath(org.tag));
    const head = { ...blank('org'), orgs, tag: org.tag, title: org.name };
    if (r?.status === 403) {
      this.#orgs = null; // the list may be out of date too
      return { ...head, status: 'no-access' };
    }
    if (r?.status !== 200 || !r.body) return { ...this.#failed(v, r?.status ?? 0, orgs), tag: org.tag, title: org.name };
    return { ...head, status: 'ready', ...orgPeople([{ tag: org.tag, body: r.body }], this.#d.selfId(), this.#d.now()) };
  }

  /** Everybody from all orgs. One org that does not answer keeps its last people; the others are not held up by it. */
  async #all(v: Viewer, orgs: Org[]): Promise<Roster> {
    const head = { ...blank('org'), orgs, all: true, title: 'All orgs' };
    for (const tag of v.boards.keys()) if (!orgs.some((o) => o.tag === tag)) v.boards.delete(tag);
    const status = new Map<string, number>();
    const now = (): Roster => {
      const ok = (o: Org) => status.get(o.tag) === 200;
      const order = [...orgs.filter(ok), ...orgs.filter((o) => !ok(o))].filter((o) => v.boards.has(o.tag));
      const r = orgPeople(order.map((o) => ({ tag: o.tag, body: v.boards.get(o.tag) })), this.#d.selfId(), this.#d.now());
      for (const p of r.people) p.orgs.sort((a, b) => orgs.findIndex((o) => o.tag === a) - orgs.findIndex((o) => o.tag === b));
      return { ...head, status: 'ready', ...r, missing: orgs.filter((o) => status.has(o.tag) && !ok(o) && status.get(o.tag) !== 403).map((o) => o.tag) };
    };
    await Promise.all(orgs.map(async (o) => {
      const r = await this.#d.get(boardPath(o.tag));
      const s = r?.status === 200 && !r.body ? 0 : (r?.status ?? 0);
      status.set(o.tag, s);
      if (s === 200) v.boards.set(o.tag, r!.body);
      else if (s === 403) v.boards.delete(o.tag); // no longer a member: nobody from it stays
      // First look: show who is there already instead of waiting for the slowest org.
      if (s === 200 && !v.stopped && v.last.status === 'loading') {
        const sofar = now();
        if (sofar.people.length) v.send(sofar);
      }
    }));
    const all = [...status.values()];
    if (all.includes(401)) return blank('org', 'signed-out');
    if (all.includes(403) && this.#orgs) this.#orgs.at = Math.min(this.#orgs.at, this.#d.now() - ORGS_MS + ORGS_RECHECK_MS);
    if (all.every((s) => s === 403)) return { ...head, status: 'no-access' };
    v.wait = all.includes(429) ? BACKOFF_MS : ROSTER_MS * Math.ceil(orgs.length / ORGS_PER_ROUND);
    const r = now();
    if (all.includes(200)) return r;
    const why = all.find((s) => s && s !== 403);
    return { ...r, status: why ? 'server-error' : 'offline', ...(why ? { httpStatus: why } : {}), missing: [], stale: r.people.length > 0 };
  }

  async #party(v: Viewer): Promise<Roster> {
    const r = await this.#d.get('/overlay/party/me');
    if (r?.status !== 200 || !r.body) return this.#failed(v, r?.status ?? 0);
    if (!r.body.party) return blank('party', 'no-party');
    return { ...blank('party', 'ready'), title: str(r.body.party.name), ...partyPeople(r.body) };
  }

  /** The player's verified orgs, main one first; or why not (HTTP status, 0 = no answer). */
  async #orgList(): Promise<Org[] | number> {
    if (this.#orgs && this.#d.now() - this.#orgs.at < ORGS_MS) return this.#orgs.list;
    const r = await this.#d.get('/overlay/my-orgs');
    if (r?.status !== 200 || !Array.isArray(r.body?.orgs)) return this.#orgs?.list ?? r?.status ?? 0;
    const list = r.body.orgs.filter((o: any) => TAG.test(str(o?.tag))).map((o: any) => ({ tag: o.tag as string, name: str(o.name) || (o.tag as string) }));
    this.#orgs = { at: this.#d.now(), list };
    return list;
  }
}
