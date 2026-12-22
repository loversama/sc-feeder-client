/**
 * Other players on the Telemetry page: the live boards the server already lets this user read
 * (GET /telemetry/board/org/:tag, verified members only; GET /telemetry/board/party for your own party, whose
 * members have `org: ''` and the id that board gives them, never an account id). Read-only.
 *
 * The watched player's place and jump come from the map's list for the same org or party (GET /starmap/people).
 *
 * Boards are polled only for the player being watched; the "who can I open" list behind the feed's names
 * is refreshed on demand and cached. Pure: fetch and auth are injected.
 */
import type { PageEvent, PersonFrame, TelemetryPerson } from '../../../shared/telemetry/page-types';
import { lastShipFromBoard } from '../../../shared/telemetry/last-ship';
import { kitFromGear } from '../../../shared/telemetry/live-gear';
import { nameOfItem } from '../item-names';
import { shipNames, type Live } from '../../../shared/telemetry/live-model';
import { JUMP_FRESH_MS, personWhere, type JumpSample, type MapPersonShared, type PersonWhere } from '../../../shared/telemetry/person-trip';
import { PARTY_BOARD } from './page-party-board';

type Board = { players?: Live[]; timeline?: Array<PageEvent & { userId: string }> };

export type PeopleDeps = {
  /** GET an API path as the signed-in user. `null` = the request never got an answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  isSignedIn: () => boolean;
  selfId: () => string | null;
  now?: () => number;
};

const ORGS_MS = 5 * 60_000;
const LIST_MS = 30_000;
const POLL_MS = 5000;
const BACKOFF_MS = 60_000;
/** A board answer waits this long for the map's, so the first frame has both; never longer. */
export const MAP_WAIT_MS = 500;

/** The map's list as last answered; `at` = when, on this PC. */
type MapAnswer = { people: MapPersonShared[]; now: number; at: number };

export class TelemetryPeople {
  #d: PeopleDeps;
  #now: () => number;
  #orgs: { at: number; tags: string[] } | null = null;
  #list: { at: number; people: TelemetryPerson[] } | null = null;
  #listing: Promise<TelemetryPerson[]> | null = null;
  #watches = new Map<number, { person: TelemetryPerson; timer: NodeJS.Timeout | null; stopped: boolean }>();

  constructor(d: PeopleDeps) {
    this.#d = d;
    this.#now = d.now ?? Date.now;
  }

  /** Signed out or switched account: forget who was visible. */
  reset(): void {
    this.#orgs = null;
    this.#list = null;
    for (const id of [...this.#watches.keys()]) this.unwatch(id);
  }

  /** Players live right now that this user may open (self excluded). Never throws; [] when offline. */
  list(): Promise<TelemetryPerson[]> {
    if (!this.#d.isSignedIn()) {
      this.#orgs = this.#list = null;
      return Promise.resolve([]);
    }
    if (this.#list && this.#now() - this.#list.at < LIST_MS) return Promise.resolve(this.#list.people);
    return (this.#listing ??= this.#fetchList().finally(() => (this.#listing = null)));
  }

  async #fetchList(): Promise<TelemetryPerson[]> {
    const self = this.#d.selfId();
    const seen = new Map<string, TelemetryPerson>();
    for (const tag of await this.#tags()) {
      const board = await this.#board(tag);
      for (const p of board.ok ? board.body.players ?? [] : []) {
        if (p.userId !== self && !seen.has(p.userId)) seen.set(p.userId, this.#person(p, tag));
      }
    }
    const people = [...seen.values()].sort((a, b) => a.username.localeCompare(b.username));
    this.#list = { at: this.#now(), people };
    return people;
  }

  /** Follow one player for a window; `send` gets a frame at once and then every few seconds. */
  watch(id: number, person: TelemetryPerson, send: (f: PersonFrame) => void): void {
    this.unwatch(id);
    const w = { person, timer: null as NodeJS.Timeout | null, stopped: false };
    this.#watches.set(id, w);
    let jump: JumpSample | null = null;
    let map: MapAnswer | null = null;
    let asking: Promise<void> | null = null;
    // One question at a time. A missed answer (no answer, 429, 5xx) leaves the last one; a refusal drops it.
    const askMap = () =>
      (asking ??= this.#places(person.org).then((a) => {
        if (a !== undefined) map = a;
        asking = null;
      }));
    const poll = async () => {
      const board = this.#board(person.org);
      const mapped = askMap();
      const r = await board;
      if (w.stopped) return;
      // 403 on the party board: you are in no party now, so they are gone like anybody who left
      const left = !person.org && !r.ok && r.status === 403;
      let wait = POLL_MS;
      if (!this.#d.isSignedIn()) send({ ok: false, reason: 'signed-out', person });
      else if (left) send({ ok: false, reason: 'not-live', person });
      else if (!r.ok) {
        if (r.status === 429) wait = BACKOFF_MS;
        else send({ ok: false, reason: r.status === 403 ? 'no-access' : r.status === 401 ? 'signed-out' : r.status ? 'server-error' : 'offline', ...(r.status ? { status: r.status } : {}), person });
      } else {
        const live = (r.body.players ?? []).find((p) => p.userId === person.userId);
        const left = lastShipFromBoard((live as { lastShip?: unknown } | undefined)?.lastShip);
        const aboard = !!left?.shipKey && (r.body.players ?? []).some((p) => p !== live && (p as { shipKey?: unknown }).shipKey === left.shipKey);
        let where: PersonWhere = {};
        if (live) {
          let give: NodeJS.Timeout | undefined;
          await Promise.race([mapped, new Promise<void>((done) => (give = setTimeout(done, MAP_WAIT_MS)))]);
          clearTimeout(give);
          if (w.stopped) return;
          const held = map as MapAnswer | null;
          // A held answer ages: the server's clock then plus the time since.
          const age = held ? this.#now() - held.at : 0;
          if (held && age <= JUMP_FRESH_MS) ({ where, sample: jump } = personWhere(held.people, live.username ?? person.username, held.now + age, jump));
        }
        if (live) send({ lastShip: left ? { ...left, live: aboard } : undefined, ok: true, person: this.#person(live, person.org), live, kit: kitFromGear(live.gear, nameOfItem), events: (r.body.timeline ?? []).filter((e) => e.userId === person.userId), ...where });
        else send({ ok: false, reason: 'not-live', person });
      }
      w.timer = setTimeout(poll, wait);
    };
    void poll();
  }

  unwatch(id: number): void {
    const w = this.#watches.get(id);
    if (!w) return;
    w.stopped = true;
    if (w.timer) clearTimeout(w.timer);
    this.#watches.delete(id);
  }

  /** Who shares their location with this org or party. null = not for this viewer; undefined = no usable answer. */
  async #places(tag: string): Promise<MapAnswer | null | undefined> {
    const r = await this.#d.get(`/starmap/people?scope=${tag ? `org&tag=${encodeURIComponent(tag)}` : 'party'}`);
    const now = Date.parse(r?.body?.generatedAt);
    if (r?.status === 401 || r?.status === 403) return null;
    return r?.status === 200 && Array.isArray(r.body?.people) && Number.isFinite(now) ? { people: r.body.people, now, at: this.#now() } : undefined;
  }

  #person(p: Live, org: string): TelemetryPerson {
    const v = p.snapshot?.vehicle?.state;
    return { userId: p.userId, username: p.username ?? 'Unknown player', org, ship: v?.class_name || v?.name ? shipNames(v.class_name ?? '', v.name ?? '').model : '', receivedAt: p.receivedAt };
  }

  async #tags(): Promise<string[]> {
    if (this.#orgs && this.#now() - this.#orgs.at < ORGS_MS) return this.#orgs.tags;
    const r = await this.#d.get('/overlay/my-orgs');
    if (r?.status !== 200 || !Array.isArray(r.body?.orgs)) return this.#orgs?.tags ?? [];
    const tags = r.body.orgs.map((o: any) => o?.tag).filter((t: unknown): t is string => typeof t === 'string' && !!t);
    this.#orgs = { at: this.#now(), tags };
    return tags;
  }

  /** `status` 0 = no answer at all. */
  async #board(tag: string): Promise<{ ok: true; body: Board } | { ok: false; status: number }> {
    const r = await this.#d.get(tag ? `/telemetry/board/org/${encodeURIComponent(tag)}` : PARTY_BOARD);
    return r?.status === 200 && r.body ? { ok: true, body: r.body } : { ok: false, status: r?.status ?? 0 };
  }
}
