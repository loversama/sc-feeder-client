/**
 * Data for the app's body cam walls (shared/telemetry/cams-host.ts).
 *
 * - One /frontend connection, open only while a page has a wall on screen.
 * - A page gets only what it subscribed to: its boards, its party, the live views it asked for.
 * - Only the server's own routes for this, named below; the token stays in this process.
 * - While the connection cannot be made, the boards are asked for every few seconds instead.
 * Pure: the socket, HTTP and timers are injected.
 */
import type { CamsAnswer, CamsBytes, CamsMessage } from '../../../shared/telemetry/cams-host';

export type HostSocket = {
  connected: boolean;
  emit: (event: string, ...args: any[]) => unknown;
  on: (event: string, fn: (...a: any[]) => void) => unknown;
  off: (event: string, fn: (...a: any[]) => void) => unknown;
};

export type CamsHostDeps = {
  open: () => HostSocket;
  close: () => void;
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  getBytes: (path: string) => Promise<{ status: number; bytes: Uint8Array | null } | null>;
  isSignedIn: () => boolean;
  selfId: () => string | null;
};

/** The server reads who we are after it accepted the connection: questions wait this long. */
export const SETTLE_MS = 500;
/** No connection for this long: ask the boards instead. */
export const FALLBACK_AFTER_MS = 8_000;
export const POLL_MS = 5_000;
/** Asking fails for this long: say that the connection is gone. */
const POLL_LOST_MS = 30_000;
const ACK_MS = 10_000;

const TAG = /^[A-Za-z0-9_-]{1,32}$/;
const ID = /^[^\s]{1,64}$/;
const SEG = String.raw`(?!(?:%2[eE])+(?:/|$))[A-Za-z0-9_%~-]{1,96}`; // no dots: nothing can climb out of the route
const JSON_PATHS = [
  /^\/telemetry\/board\/party$/,
  /^\/starmap\/people\?scope=party(&tag=)?$/,
  /^\/starmap\/people\?scope=org&tag=[A-Za-z0-9_-]{1,32}$/,
  /^\/telemetry\/bodycam\/party$/,
  /^\/telemetry\/bodycam\/org\/[A-Za-z0-9_-]{1,32}$/,
];
const BYTE_PATHS = [new RegExp(`^/telemetry/bodycam/party/${SEG}/frame$`), new RegExp(`^/telemetry/bodycam/org/[A-Za-z0-9_-]{1,32}/${SEG}/frame$`)];

type Page = { send: (m: CamsMessage) => void; orgs: Set<string>; party: boolean; watches: Set<string> };

const ORG_EVENTS = ['telemetryBoard', 'telemetryBoardUpdate', 'telemetryBoardShips'];
const PARTY_EVENTS = ['overlay_roster', 'overlay_party', 'overlay_party_available'];
const CAM_EVENTS = ['bodycamUpdated', 'bodycamCleared', 'bodycamLiveFrame', 'bodycamLiveEnded'];

export class CamsHost {
  #d: CamsHostDeps;
  #pages = new Map<number, Page>();
  #socket: HostSocket | null = null;
  #listeners: Array<[string, (...a: any[]) => void]> = [];
  #settled = false;
  #polling = false;
  #polledOk = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  /** While asking: who each cam list named last time. */
  #listed = new Map<string, Set<string>>();
  /** Grows with every account: an answer asked for before it is not handed on. */
  #account = 0;

  constructor(d: CamsHostDeps) {
    this.#d = d;
  }

  get #connected(): boolean {
    return this.#polling || (this.#settled && !!this.#socket?.connected);
  }

  /** A wall is on screen. */
  attach(id: number, send: (m: CamsMessage) => void): { connected: boolean; selfId: string | null } {
    this.detach(id);
    // Signed out the page is only remembered, to be told when an account signs in. Nothing is opened or asked.
    this.#pages.set(id, { send, orgs: new Set(), party: false, watches: new Set() });
    if (!this.#d.isSignedIn()) return { connected: false, selfId: null };
    this.#open();
    return { connected: this.#connected, selfId: this.#d.selfId() };
  }

  /** The wall left the screen: its subscriptions end; with the last one the connection does. */
  detach(id: number): void {
    const p = this.#pages.get(id);
    if (!p) return;
    for (const userId of [...p.watches]) this.#unwatch(p, userId);
    for (const tag of [...p.orgs]) this.#leaveOrg(p, tag);
    if (p.party) this.#leaveParty(p);
    this.#pages.delete(id);
    if (!this.#pages.size) this.#close();
  }

  /** Signed out or another account: the connection and everything asked through it is dropped. */
  reset(): void {
    this.#account++;
    const pages = [...this.#pages.values()];
    this.#pages.clear();
    this.#close();
    for (const p of pages) p.send({ event: 'reset' });
  }

  async emit(id: number, event: unknown, payload: any, ack: boolean): Promise<unknown> {
    const p = this.#pages.get(id);
    if (!p) return null;
    const tag = typeof payload?.tag === 'string' && TAG.test(payload.tag) ? payload.tag.toUpperCase() : '';
    const userId = typeof payload?.userId === 'string' && ID.test(payload.userId) ? payload.userId : '';
    switch (event) {
      case 'subscribe_telemetry_board':
        if (payload?.scope !== 'org' || !tag) return null;
        p.orgs.add(tag);
        if (this.#polling) void this.#pollOrg(tag);
        else this.#send(event, { scope: 'org', tag });
        return null;
      case 'unsubscribe_telemetry_board':
        this.#leaveOrg(p, tag);
        return null;
      case 'subscribe_party_board':
        p.party = true;
        return this.#polling ? this.#pollParty() : this.#ask(event);
      case 'unsubscribe_party_board':
        this.#leaveParty(p);
        return null;
      case 'bodycam_live_watch': {
        const where = payload?.party === true ? { party: true } : tag ? { tag: payload.tag } : null;
        if (!userId || !where || this.#polling) return { ok: false };
        p.watches.add(userId);
        const res: any = await this.#ask(event, { ...where, userId, room: true });
        if (res?.ok !== true) p.watches.delete(userId);
        // Given up, or the page left, while the server was answering: that view ends here.
        else if (!p.watches.has(userId) || this.#pages.get(id) !== p) this.#endWatch(userId);
        return ack ? (res ?? { ok: false }) : null;
      }
      case 'bodycam_live_unwatch':
        if (userId) this.#unwatch(p, userId);
        return null;
      case 'bodycam_live_heartbeat': {
        const visible = payload?.visible === true;
        // Hidden ends every view of this connection: not while another window still watches.
        if (!visible && [...this.#pages.values()].some((o) => o !== p && o.watches.size)) {
          for (const u of [...p.watches]) this.#unwatch(p, u);
          return { ok: true, watching: [] };
        }
        const focus = typeof payload?.focus === 'string' && ID.test(payload.focus) ? payload.focus : undefined;
        return this.#ask(event, { visible, ...(focus ? { focus } : {}) });
      }
      default:
        return null;
    }
  }

  async get(id: number, path: unknown): Promise<CamsAnswer> {
    const account = this.#account;
    if (!this.#socket || !this.#pages.has(id) || typeof path !== 'string' || !JSON_PATHS.some((r) => r.test(path))) return { status: 0, data: null };
    const r = await this.#d.get(path);
    return !r || account !== this.#account ? { status: 0, data: null } : { status: r.status, data: r.body };
  }

  async bytes(id: number, path: unknown): Promise<CamsBytes> {
    const account = this.#account;
    if (!this.#socket || !this.#pages.has(id) || typeof path !== 'string' || !BYTE_PATHS.some((r) => r.test(path))) return { status: 0, bytes: null };
    const r = await this.#d.getBytes(path);
    return !r || account !== this.#account ? { status: 0, bytes: null } : { status: r.status, bytes: r.bytes };
  }

  /* ---- the connection ---- */

  #open(): void {
    if (this.#socket) return;
    const s = (this.#socket = this.#d.open());
    const on = (event: string, fn: (...a: any[]) => void) => {
      s.on(event, fn);
      this.#listeners.push([event, fn]);
    };
    const connected = () => {
      this.#later(SETTLE_MS, () => {
        // Asking instead until now: the pages start over on the real connection.
        if (this.#polling) this.#tell('disconnect');
        this.#polling = false;
        this.#settled = true;
        this.#tell('connect');
      });
    };
    on('connect', connected);
    on('disconnect', () => {
      this.#settled = false;
      for (const p of this.#pages.values()) p.watches.clear(); // the server drops them with the connection
      if (this.#polling) return;
      this.#tell('disconnect');
      this.#later(FALLBACK_AFTER_MS, () => this.#fallBack());
    });
    for (const e of [...ORG_EVENTS, ...PARTY_EVENTS, ...CAM_EVENTS]) on(e, (data) => this.#forward(e, data));
    if (s.connected) connected();
    else this.#later(FALLBACK_AFTER_MS, () => this.#fallBack());
  }

  #close(): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = null;
    for (const [e, fn] of this.#listeners) this.#socket?.off(e, fn);
    this.#listeners = [];
    if (this.#socket) this.#d.close();
    this.#socket = null;
    this.#settled = this.#polling = false;
    this.#listed.clear();
  }

  /** One timer at a time: the settle, the wait before asking instead, or the next round of asking. */
  #later(ms: number, fn: () => void): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(fn, ms);
  }

  #send(event: string, payload?: unknown): void {
    // Not while disconnected: the client would keep it and send it later.
    if (this.#socket?.connected) this.#socket.emit(event, ...(payload === undefined ? [] : [payload]));
  }

  #ask(event: string, payload?: unknown): Promise<unknown> {
    const s = this.#socket;
    if (!s?.connected) return Promise.resolve(null);
    return new Promise((resolve) => {
      const give = setTimeout(() => resolve(null), ACK_MS);
      const ack = (res: unknown) => {
        clearTimeout(give);
        resolve(res ?? null);
      };
      s.emit(event, ...(payload === undefined ? [ack] : [payload, ack]));
    });
  }

  #tell(event: string): void {
    for (const p of this.#pages.values()) p.send({ event });
  }

  /** A server message goes to the pages that asked for it, and to no other. */
  #forward(event: string, data: any): void {
    for (const p of this.#pages.values()) {
      const wanted = ORG_EVENTS.includes(event)
        ? data?.tag ? p.orgs.has(data.tag) : p.orgs.size > 0 && (event === 'telemetryBoardUpdate' || data?.scope === 'org')
        : PARTY_EVENTS.includes(event) ? p.party
        : event === 'bodycamLiveFrame' || event === 'bodycamLiveEnded' ? p.watches.has(data?.userId)
        : data?.party === true ? p.party : p.orgs.size > 0;
      if (wanted) p.send({ event, data });
      if (event === 'bodycamLiveEnded') p.watches.delete(data?.userId);
    }
  }

  /* ---- leaving ---- */

  #unwatch(p: Page, userId: string): void {
    if (p.watches.delete(userId)) this.#endWatch(userId);
  }

  #endWatch(userId: string): void {
    if (![...this.#pages.values()].some((o) => o.watches.has(userId))) this.#send('bodycam_live_unwatch', { userId });
  }

  #leaveOrg(p: Page, tag: string): void {
    if (p.orgs.delete(tag) && ![...this.#pages.values()].some((o) => o.orgs.has(tag))) this.#send('unsubscribe_telemetry_board', { scope: 'org', tag });
  }

  #leaveParty(p: Page): void {
    if (!p.party) return;
    p.party = false;
    if (![...this.#pages.values()].some((o) => o.party)) this.#send('unsubscribe_party_board');
  }

  /* ---- without the connection ---- */

  #fallBack(): void {
    if (this.#socket?.connected) return;
    this.#polling = true;
    this.#polledOk = Date.now();
    this.#tell('connect'); // the pages subscribe again, and are answered by asking
    this.#later(POLL_MS, () => void this.#round());
  }

  async #round(): Promise<void> {
    if (!this.#polling) return;
    const account = this.#account;
    const pages = [...this.#pages.values()];
    for (const tag of new Set(pages.flatMap((p) => [...p.orgs]))) await this.#pollOrg(tag);
    if (pages.some((p) => p.party)) {
      const a: any = await this.#pollParty();
      if (a?.ok) this.#forward('overlay_roster', a.roster);
      else if (a?.error === 'no-party') this.#forward('overlay_party', null);
      await this.#pollCams('');
    }
    for (const tag of new Set(pages.flatMap((p) => [...p.orgs]))) await this.#pollCams(tag);
    if (!this.#polling || account !== this.#account) return;
    if (Date.now() - this.#polledOk > POLL_LOST_MS) {
      this.#polling = false;
      this.#tell('disconnect');
      return void this.#later(FALLBACK_AFTER_MS, () => this.#fallBack());
    }
    this.#later(POLL_MS, () => void this.#round());
  }

  async #pollOrg(tag: string): Promise<void> {
    const account = this.#account;
    const r = await this.#d.get(`/telemetry/board/org/${encodeURIComponent(tag)}`);
    if (!this.#polling || account !== this.#account || !r) return;
    if (r.status === 200 && r.body) {
      this.#polledOk = Date.now();
      this.#forward('telemetryBoard', { ok: true, scope: 'org', tag, board: r.body });
    } else if (r.status === 403) this.#forward('telemetryBoard', { ok: false, scope: 'org', tag });
  }

  /** The cam notices the connection would bring, read from the list: a new picture, or a cam that is gone. '' = the party. */
  async #pollCams(tag: string): Promise<void> {
    const account = this.#account;
    const r = await this.#d.get(tag ? `/telemetry/bodycam/org/${encodeURIComponent(tag)}` : '/telemetry/bodycam/party');
    if (!this.#polling || account !== this.#account || !r) return;
    const party = tag ? {} : { party: true };
    const frames: any[] = r.status === 200 && Array.isArray(r.body?.frames) ? r.body.frames : [];
    if (r.status !== 200 && r.status !== 403 && r.status !== 404) return;
    const now = new Set<string>();
    for (const f of frames) {
      if (typeof f?.userId !== 'string') continue;
      now.add(f.userId);
      if (f.ageMs <= POLL_MS * 2) this.#forward('bodycamUpdated', { userId: f.userId, ...party });
    }
    for (const userId of this.#listed.get(tag) ?? []) if (!now.has(userId)) this.#forward('bodycamCleared', { userId, ...party });
    this.#listed.set(tag, now);
  }

  /** The answer of subscribe_party_board, asked over HTTP. */
  async #pollParty(): Promise<unknown> {
    const account = this.#account;
    const r = await this.#d.get('/overlay/party/me');
    if (account !== this.#account || r?.status !== 200 || !r.body) return null;
    this.#polledOk = Date.now();
    return r.body.party ? { ok: true, roster: r.body.roster, selfId: r.body.selfId ?? r.body.party.selfId } : { ok: false, error: 'no-party' };
  }
}
