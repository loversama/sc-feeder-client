/**
 * The others in the ship you are in, for the Crew panel: from the boards the player may already read,
 *   GET /telemetry/board/org/:tag (their verified orgs) and GET /telemetry/board/party.
 * Asked only while a page shows the panel and you are in a ship. Pure: fetch, auth and timers are injected.
 */
import { crewOf, joinCrews, type CrewMate } from '../../../shared/telemetry/crew';

export type CrewDeps = {
  /** GET an API path as the signed-in user. `null` = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  isSignedIn: () => boolean;
  selfId: () => string | null;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

/** With company the list is asked for often; alone in the ship it can wait. */
export const CREW_MS = 3000;
export const ALONE_MS = 10_000;
const BACKOFF_MS = 60_000;
const ORGS_MS = 5 * 60_000;
/** A board that does not answer keeps its people this long. */
const KEEP_MS = 15_000;
const TAG = /^[A-Za-z0-9_-]{1,32}$/;

type Source = { path: string; tag: string };
type Viewer = { send: (c: CrewMate[]) => void; timer: unknown; stopped: boolean; round: number; last: Map<string, { at: number; list: CrewMate[] | null }> };

export class PageCrew {
  #d: Required<CrewDeps>;
  #viewers = new Map<number, Viewer>();
  #orgs: { at: number; tags: string[] } | null = null;

  constructor(d: CrewDeps) {
    this.#d = { now: Date.now, setTimer: (fn, ms) => setTimeout(fn, ms), clearTimer: (t) => clearTimeout(t as NodeJS.Timeout), ...d };
  }

  show(id: number, send: (c: CrewMate[]) => void): void {
    this.hide(id);
    const v: Viewer = { send, timer: null, stopped: false, round: 0, last: new Map() };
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

  /** Signed out or another account: nobody of the old one stays. */
  reset(): void {
    this.#orgs = null;
    for (const [id, v] of [...this.#viewers]) {
      v.send([]);
      this.show(id, v.send);
    }
  }

  async #poll(v: Viewer): Promise<void> {
    let crew: CrewMate[] = [];
    let limited = false;
    if (this.#d.isSignedIn()) {
      const sources: Source[] = [...(await this.#tags()).map((tag) => ({ tag, path: `/telemetry/board/org/${encodeURIComponent(tag)}` })), { tag: '', path: '/telemetry/board/party' }];
      for (const p of v.last.keys()) if (!sources.some((s) => s.path === p)) v.last.delete(p);
      // Boards that had company are asked every time, the others every third.
      const ask = sources.filter((s) => v.round % 3 === 0 || v.last.get(s.path)?.list?.length);
      v.round++;
      await Promise.all(ask.map(async (s) => {
        const r = await this.#d.get(s.path);
        const now = this.#d.now();
        if (r?.status === 429) limited = true;
        if (r?.status === 200) v.last.set(s.path, { at: now, list: crewOf(r.body, s.tag, now, this.#d.selfId()) });
        // refused, or not in a party: at once; no answer or an error: after a while
        else if ((r && r.status < 500 && r.status !== 429) || now - (v.last.get(s.path)?.at ?? 0) > KEEP_MS) v.last.delete(s.path);
      }));
      crew = joinCrews(sources.map((s) => v.last.get(s.path)?.list ?? null));
    } else v.last.clear();
    if (v.stopped) return;
    v.send(crew);
    v.timer = this.#d.setTimer(() => void this.#poll(v), limited ? BACKOFF_MS : crew.length ? CREW_MS : ALONE_MS / 3);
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
const text = (x: unknown): string => (typeof x === 'string' ? x : '');
