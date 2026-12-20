/**
 * Who is live in your org or party, for the Telemetry page's Org and Party views. Read-only, existing routes:
 *   GET /overlay/my-orgs and /telemetry/board/org/:tag (verified members; only people who share with that org),
 *   GET /overlay/party/me (your party's live list; only members who share with their party have values).
 * The party list names its members with ids that mean nothing outside it, so those people cannot be opened.
 *
 * Asked only while a page shows the view. Pure: fetch, auth and timers are injected.
 */
import type { Roster, RosterKind, RosterPerson } from '../../../shared/telemetry/roster-types';
import { buildRow, shipNames, type BoardEvent, type Live } from '../../../shared/telemetry/live-model';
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
const TAG = /^[A-Za-z0-9_-]{1,32}$/;

type Org = { tag: string; name: string };
type Viewer = { kind: RosterKind; wanted: string; send: (r: Roster) => void; last: Roster; timer: unknown; stopped: boolean };

const str = (x: unknown, max = 64): string => (typeof x === 'string' ? x.slice(0, max) : '');
const pct = (x: unknown): number | null => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(100, Math.round(x))) : null);

/** PILOT -> Pilot; no role = ''. */
const roleText = (x: unknown): string => {
  const r = str(x).replace(/^ACTOR_CREW_ROLE_/i, '').replace(/_/g, ' ').trim().toLowerCase();
  return !r || r === 'none' || r === 'unspecified' ? '' : r[0].toUpperCase() + r.slice(1);
};

/** An org board -> cards, yourself left out. A row we cannot read is left out too. */
export function orgPeople(body: any, self: string | null, now: number): RosterPerson[] {
  const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(body?.timeline) ? body.timeline : [];
  const out = new Map<string, RosterPerson>();
  for (const p of Array.isArray(body?.players) ? (body.players as Live[]) : []) {
    if (!p?.userId || p.userId === self || out.has(p.userId)) continue;
    try {
      const row = buildRow(p, { now, events: timeline.filter((e) => e.userId === p.userId) });
      const v = camVitals(row);
      out.set(p.userId, {
        id: p.userId, name: str(p.username) || 'Unknown player', canOpen: true, live: true, condition: v.condition, status: v.status, ship: v.ship, role: v.role,
        health: v.health, oxygen: v.oxygen, heartRate: v.heartRate, hull: row.ship?.hull ?? null, shields: row.ship?.shields ?? null, signal: v.signal,
      });
    } catch {
      /* not a row we know */
    }
  }
  return [...out.values()].sort(byName);
}

/** GET /overlay/party/me -> cards, yourself left out. Live members first. */
export function partyPeople(body: any): RosterPerson[] {
  const self = body?.selfId ?? body?.party?.selfId;
  const ships = new Map<string, any>((Array.isArray(body?.roster?.ships) ? body.roster.ships : []).map((s: any) => [s?.key, s]));
  const out: RosterPerson[] = [];
  for (const m of Array.isArray(body?.roster?.members) ? body.roster.members : []) {
    if (typeof m?.userId !== 'string' || m.userId === self) continue;
    const live = m.status !== 'offline';
    const s = live && m.shipKey ? ships.get(m.shipKey) : undefined;
    out.push({
      id: m.userId, name: str(m.name) || 'Unknown player', canOpen: false, live,
      condition: m.status === 'dead' || m.status === 'downed' ? m.status : 'ok',
      status: m.status === 'ship' ? 'In ship' : m.status === 'foot' ? 'On foot' : '',
      ship: s ? shipNames(str(s.className), str(s.name, 96)).model : '', role: s ? roleText(m.crewRole) : '',
      health: pct(m.health), oxygen: pct(m.o2), heartRate: null, hull: s ? pct(s.hull) : null, shields: s ? pct(s.shields) : null, signal: 'ok',
    });
  }
  return out.sort((a, b) => Number(b.live) - Number(a.live) || byName(a, b));
}

const byName = (a: RosterPerson, b: RosterPerson) => a.name.localeCompare(b.name);
const blank = (kind: RosterKind, status: Roster['status'] = 'loading'): Roster => ({ kind, status, orgs: [], tag: '', title: '', people: [], stale: false });

export class TelemetryRoster {
  #d: Required<RosterDeps>;
  #viewers = new Map<number, Viewer>();
  #orgs: { at: number; list: Org[] } | null = null;

  constructor(d: RosterDeps) {
    this.#d = { now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout), ...d };
  }

  /** A page shows the view: the list at once, then every few seconds. `tag` = the org picked ('' = the main one). */
  show(id: number, kind: RosterKind, tag: string, send: (r: Roster) => void): void {
    this.hide(id);
    const v: Viewer = { kind, wanted: TAG.test(tag) ? tag : '', send, last: blank(kind), timer: null, stopped: false };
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
    for (const [id, v] of [...this.#viewers]) this.show(id, v.kind, '', v.send);
  }

  async #poll(v: Viewer): Promise<void> {
    let wait = ROSTER_MS;
    const next = !this.#d.isSignedIn() ? blank(v.kind, 'signed-out') : await (v.kind === 'org' ? this.#org(v) : this.#party(v));
    if (v.stopped) return;
    if (next.httpStatus === 429) wait = BACKOFF_MS;
    v.last = next;
    v.send(next);
    v.timer = this.#d.setTimer(() => void this.#poll(v), wait);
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
    const org = orgs.find((o) => o.tag === v.wanted) ?? orgs[0];
    const r = await this.#d.get(`/telemetry/board/org/${encodeURIComponent(org.tag)}`);
    const head = { kind: 'org' as const, orgs, tag: org.tag, title: org.name };
    if (r?.status === 403) {
      this.#orgs = null; // the list may be out of date too
      return { ...head, status: 'no-access', people: [], stale: false };
    }
    if (r?.status !== 200 || !r.body) return { ...this.#failed(v, r?.status ?? 0, orgs), tag: org.tag, title: org.name };
    return { ...head, status: 'ready', people: orgPeople(r.body, this.#d.selfId(), this.#d.now()), stale: false };
  }

  async #party(v: Viewer): Promise<Roster> {
    const r = await this.#d.get('/overlay/party/me');
    if (r?.status !== 200 || !r.body) return this.#failed(v, r?.status ?? 0);
    if (!r.body.party) return blank('party', 'no-party');
    return { ...blank('party', 'ready'), title: str(r.body.party.name), people: partyPeople(r.body) };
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
