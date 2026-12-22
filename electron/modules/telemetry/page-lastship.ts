/**
 * The ship you got out of while somebody who shares with you is still in it: shown live from their row.
 *
 * The server says which ship that is (`lastShipKey` on the org and party boards); without its word nothing is
 * matched here. A key means something only inside the answer it came with, so it is never kept or compared.
 * Asked only while the page shows the ship you left. Pure: fetch, auth and timers are injected.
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

/** While somebody is aboard it is asked often, so that it ends within seconds. */
export const LIVE_MS = 3000;
export const IDLE_MS = 10_000;
const BACKOFF_MS = 60_000;
const ORGS_MS = 5 * 60_000;
const PARTY = '/telemetry/board/party';
const TAG = /^[A-Za-z0-9_-]{1,32}$/;

type Source = { path: string; tag: string };
type Found = { ship: LiveShip | null; limited?: true };
type Viewer = { send: (s: LiveShip | null) => void; timer: unknown; stopped: boolean; /** where it was found last time */ from: Source | null };

const text = (x: unknown, max = 64): string => (typeof x === 'string' ? x.slice(0, max) : '');

/** One board's answer -> the ship, or null when nobody on it is in the one you left. */
export function liveShipOf(body: any, tag: string, now: number): LiveShip | null {
  const key = text(body?.lastShipKey, 200);
  if (!key || !Array.isArray(body?.players)) return null;
  const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(body.timeline) ? body.timeline : [];
  const aboard = (body.players as Array<Live & { shipKey?: unknown; you?: boolean }>)
    .filter((p) => p?.shipKey === key && !p.you && (p.snapshot as any)?.vehicle)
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
    vehicle: (first.snapshot as any).vehicle,
    crew,
    // an org mate's telemetry can be opened; the party's ids lead nowhere else
    person: tag && first.userId ? { userId: first.userId, username: text(first.username), org: tag, ship: '', receivedAt: text(first.receivedAt) } : null,
  };
}

export class LastShipLive {
  #d: Required<LastShipLiveDeps>;
  #viewers = new Map<number, Viewer>();
  #orgs: { at: number; tags: string[] } | null = null;

  constructor(d: LastShipLiveDeps) {
    this.#d = { now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout), ...d };
  }

  show(id: number, send: (s: LiveShip | null) => void): void {
    this.hide(id);
    const v: Viewer = { send, timer: null, stopped: false, from: null };
    this.#viewers.set(id, v);
    void this.#poll(v);
  }

  hide(id: number): void {
    const v = this.#viewers.get(id);
    if (!v) return;
    v.stopped = true;
    if (v.timer) this.#d.clearTimer(v.timer);
    this.#viewers.delete(id);
  }

  /** Signed out or another account: nothing of the old one stays. */
  reset(): void {
    this.#orgs = null;
    for (const [id, v] of [...this.#viewers]) {
      v.send(null);
      this.show(id, v.send);
    }
  }

  async #poll(v: Viewer): Promise<void> {
    const found = this.#d.isSignedIn() ? await this.#find(v) : { ship: null };
    if (v.stopped) return;
    v.send(found.ship);
    v.timer = this.#d.setTimer(() => void this.#poll(v), found.limited ? BACKOFF_MS : found.ship ? LIVE_MS : IDLE_MS);
  }

  /** The board that had it last is asked alone; when it no longer has, all of them again. Org boards first: they can be opened. */
  async #find(v: Viewer): Promise<Found> {
    if (v.from) {
      const had = await this.#ask(v.from);
      if (had.ship || had.limited) return had;
      v.from = null;
    }
    const sources = [...(await this.#tags()).map((tag) => ({ tag, path: `/telemetry/board/org/${encodeURIComponent(tag)}` })), { tag: '', path: PARTY }];
    for (const source of sources) {
      const r = await this.#ask(source);
      if (r.ship) v.from = source;
      if (r.ship || r.limited) return r;
    }
    return { ship: null };
  }

  /** No answer, not a member, not in a party, a server without the route: nothing from this board. */
  async #ask(s: Source): Promise<Found> {
    const r = await this.#d.get(s.path);
    if (r?.status === 429) return { ship: null, limited: true };
    return { ship: r?.status === 200 ? liveShipOf(r.body, s.tag, this.#d.now()) : null };
  }

  async #tags(): Promise<string[]> {
    if (this.#orgs && this.#d.now() - this.#orgs.at < ORGS_MS) return this.#orgs.tags;
    const r = await this.#d.get('/overlay/my-orgs');
    if (r?.status !== 200 || !Array.isArray(r.body?.orgs)) return this.#orgs?.tags ?? [];
    const tags = r.body.orgs.map((o: any) => text(o?.tag)).filter((t: string) => TAG.test(t));
    this.#orgs = { at: this.#d.now(), tags };
    return tags;
  }
}
