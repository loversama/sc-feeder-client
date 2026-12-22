/**
 * The ship you got out of while somebody who shares with you is still in it: shown live from their row.
 *
 * The server says which ship that is (`lastShipKey` on the org and party boards); without its word nothing is
 * matched here. A key means something only inside the answer it came with, so it is never kept or compared.
 * Asked only while a page shows the ship you left, and once for all windows that do. The party (the likely place)
 * every PARTY_MS, each org board every ORG_MS, spread out so that they are not asked together. While somebody is
 * aboard only the board that names the ship is asked. Pure: fetch, auth and timers are injected.
 */
import { buildRow, type BoardEvent, type Live } from '../../../shared/telemetry/live-model';
import type { LiveShip } from '../../../shared/telemetry/last-ship';

export type LastShipLiveDeps = {
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  isSignedIn: () => boolean;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

/** While somebody is aboard, so that it ends within seconds. The party board is never asked faster than this. */
export const LIVE_MS = 3000;
export const PARTY_LIVE_MS = 5000;
export const PARTY_MS = 10_000;
export const ORG_MS = 60_000;
const BACKOFF_MS = 60_000;
const ORGS_MS = 5 * 60_000;
const PARTY = '/telemetry/board/party';
const TAG = /^[A-Za-z0-9_-]{1,32}$/;

type Source = { path: string; tag: string; due: number };
type Send = (s: LiveShip | null) => void;

const text = (x: unknown, max = 64): string => (typeof x === 'string' ? x.slice(0, max) : '');

/** One board's answer -> the ship, or null when nobody on it is in the one you left. */
export function liveShipOf(body: any, tag: string, now: number): LiveShip | null {
  const key = text(body?.lastShipKey, 200);
  if (!key || !Array.isArray(body?.players)) return null;
  const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(body.timeline) ? body.timeline : [];
  const aboard = (body.players as Array<Live & { shipKey?: unknown; you?: boolean }>)
    .filter((p) => p?.shipKey === key && !p.you && (p.snapshot as any)?.vehicle?.state)
    // the newest reading of the ship first
    .sort((a, b) => (Date.parse(b.receivedAt) || 0) - (Date.parse(a.receivedAt) || 0));
  if (!aboard.length) return null;
  const crew: LiveShip['crew'] = [];
  for (const p of aboard) {
    try {
      const row = buildRow(p, { now, events: timeline.filter((e) => e.userId === p.userId) });
      crew.push({ name: text(p.username) || 'Unknown player', seat: row.seat, role: row.role });
    } catch {
      crew.push({ name: text(p.username) || 'Unknown player', seat: '', role: '' });
    }
  }
  const first = aboard[0];
  return {
    vehicle: (first.snapshot as any).vehicle.state,
    crew,
    // their telemetry can be opened on the board that named the ship (tag '' = the party's)
    person: first.userId ? { userId: first.userId, username: text(first.username), org: tag, ship: '', receivedAt: text(first.receivedAt) } : null,
  };
}

export class LastShipLive {
  #d: Required<LastShipLiveDeps>;
  #viewers = new Map<number, Send>();
  #orgs: { at: number; tags: string[] } | null = null;
  #sources: Source[] = [];
  /** The board that names the ship now; only it is asked. */
  #from: Source | null = null;
  #ship: LiveShip | null = null;
  #timer: unknown = null;
  /** Goes up when the polling starts or stops: an answer from before is thrown away. */
  #run = 0;
  #partyAsked = -Infinity;

  constructor(d: LastShipLiveDeps) {
    this.#d = { now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout), ...d };
  }

  show(id: number, send: Send): void {
    const first = !this.#viewers.size;
    this.#viewers.set(id, send);
    if (first) void this.#start();
    else send(this.#ship);
  }

  hide(id: number): void {
    if (this.#viewers.delete(id) && !this.#viewers.size) this.#stop();
  }

  /** Signed out or another account: nothing of the old one stays. */
  reset(): void {
    this.#orgs = null;
    this.#stop();
    this.#tell(null);
    if (this.#viewers.size) void this.#start();
  }

  #stop(): void {
    this.#run++;
    if (this.#timer) this.#d.clearTimer(this.#timer);
    this.#timer = null;
    this.#sources = [];
    this.#from = null;
    this.#ship = null;
  }

  #tell(ship: LiveShip | null): void {
    this.#ship = ship;
    for (const send of this.#viewers.values()) send(ship);
  }

  #wait(run: number, ms: number): void {
    if (run === this.#run) this.#timer = this.#d.setTimer(() => void this.#step(run), ms);
  }

  async #start(): Promise<void> {
    const run = ++this.#run;
    await this.#plan(run);
    if (run === this.#run) await this.#step(run);
  }

  /** The party first and at once (unless just asked), then the orgs, spread over their minute. */
  async #plan(run: number): Promise<void> {
    const tags = this.#d.isSignedIn() ? await this.#tags() : [];
    if (run !== this.#run) return;
    const now = this.#d.now();
    this.#sources = [
      { tag: '', path: PARTY, due: Math.max(now, this.#partyAsked + PARTY_LIVE_MS) },
      ...tags.map((tag, i) => ({ tag, path: `/telemetry/board/org/${encodeURIComponent(tag)}`, due: now + Math.round((ORG_MS * i) / tags.length) })),
    ];
  }

  /** One request, then the wait for the next. */
  async #step(run: number): Promise<void> {
    if (run !== this.#run) return;
    if (!this.#d.isSignedIn()) return this.#wait(run, PARTY_MS);
    if (!this.#from && this.#orgs && this.#d.now() - this.#orgs.at >= ORGS_MS) await this.#plan(run);
    if (run !== this.#run) return;
    const now = this.#d.now();
    const source = this.#from ?? this.#sources.reduce<Source | null>((a, b) => (!a || b.due < a.due ? b : a), null);
    if (!source) return this.#wait(run, PARTY_MS);
    if (!this.#from && source.due > now) return this.#wait(run, source.due - now);
    if (!source.tag) this.#partyAsked = now;
    const r = await this.#d.get(source.path);
    if (run !== this.#run) return;
    source.due = now + (source.tag ? ORG_MS : PARTY_MS);
    if (r?.status === 429) {
      this.#from = null;
      this.#tell(null);
      return this.#wait(run, BACKOFF_MS);
    }
    // no answer, not a member, not in a party, a server without the route: nothing from this board
    const ship = r?.status === 200 ? liveShipOf(r.body, source.tag, this.#d.now()) : null;
    const lost = !ship && this.#from === source;
    this.#from = ship ? source : null;
    this.#tell(ship);
    if (ship) return this.#wait(run, source.tag ? LIVE_MS : PARTY_LIVE_MS);
    // back to looking around: the boards left unasked meanwhile are spread out again, not asked all at once
    if (lost) await this.#plan(run);
    const next = Math.min(...this.#sources.map((x) => x.due));
    this.#wait(run, Math.max(lost ? LIVE_MS : 0, next - this.#d.now()));
  }

  async #tags(): Promise<string[]> {
    if (this.#orgs && this.#d.now() - this.#orgs.at < ORGS_MS) return this.#orgs.tags;
    const r = await this.#d.get('/overlay/my-orgs');
    const got = r?.status === 200 && Array.isArray(r.body?.orgs);
    const tags: string[] = got ? r!.body.orgs.map((o: any) => text(o?.tag)).filter((t: string) => TAG.test(t)) : (this.#orgs?.tags ?? []);
    // a failed look is not repeated at once either
    this.#orgs = { at: got ? this.#d.now() : this.#d.now() - ORGS_MS + ORG_MS, tags };
    return tags;
  }
}
