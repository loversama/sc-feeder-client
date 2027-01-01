/**
 * Body cams on the Telemetry page: stills of org mates who share their camera with this player, and live view
 * on demand. Only the server's existing routes and rules (BODYCAM-SPEC.md):
 *   GET /telemetry/bodycam/status, /overlay/my-orgs, /telemetry/bodycam/org/:tag (verified members only),
 *   GET /telemetry/bodycam/org/:tag/:userId/frame, and on the /frontend socket bodycam_live_watch /
 *   _heartbeat / _unwatch with bodycamLiveFrame / bodycamLiveEnded.
 * The server only lists people who share with the viewer's org, so nobody else can appear. There is no
 * party route for body cams: party members show when they share with an org the player is in.
 *
 * Cheap: nothing runs while no page shows the widget. The listing is polled every LIST_MS while it is visible,
 * a still is downloaded only when it changed, and a live view runs only while that page watches it.
 * Pure: HTTP, the socket and timers are injected (tests use fakes).
 */
import { CAM_STALE_MS, LIVE_ENDED, liveError, type CamLive, type CamPerson, type CamVitals, type CamWall, type SelfCam } from '../../../shared/telemetry/bodycam-types';

export type CamSocket = {
  connected: boolean;
  emit(event: string, payload: unknown, ack?: (res: any) => void): void;
  on(event: string, fn: (...a: any[]) => void): void;
  off(event: string, fn: (...a: any[]) => void): void;
};

export type BodycamDeps = {
  /** GET JSON as the signed-in user; null = no answer. */
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  /** GET bytes as the signed-in user; null = no answer. */
  getBytes: (path: string) => Promise<{ status: number; bytes: Uint8Array | null } | null>;
  isSignedIn: () => boolean;
  selfId: () => string | null;
  /** The /frontend socket (live view); null = not connected. */
  socket: () => CamSocket | null;
  /** The connection is opened while a page shows the widget, and closed with the last. */
  need?: (needed: boolean) => void;
  /** Vitals per user id from the org live boards the player can already read (GET /telemetry/board/org/:tag). */
  vitals?: (tags: string[]) => Promise<Map<string, CamVitals>>;
  selfCam?: () => SelfCam | null;
  now?: () => number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};

export const LIST_MS = 10_000;
const ORGS_MS = 5 * 60_000;
const HEARTBEAT_MS = 10_000;

type Viewer = { send: (w: CamWall) => void; sendLive: (l: CamLive | null) => void; live: CamLive | null; org: string | null; token: number; beat: unknown };

const jpeg = (b: Uint8Array) => `data:image/jpeg;base64,${Buffer.from(b).toString('base64')}`;

export class BodycamWall {
  #d: Required<Omit<BodycamDeps, 'vitals' | 'selfCam'>> & Pick<BodycamDeps, 'vitals' | 'selfCam'>;
  #viewers = new Map<number, Viewer>();
  #wall: CamWall = { status: 'loading', people: [], self: null, stale: false };
  /** userId -> capture time (ms, local clock) of the still held in `#wall`. */
  #shotAt = new Map<string, number>();
  #orgs: { at: number; tags: string[] } | null = null;
  #timer: unknown = null;
  #run = 0;
  #seq = 0;
  #bound: CamSocket | null = null;

  constructor(d: BodycamDeps) {
    this.#d = {
      now: Date.now,
      setTimer: (fn: () => void, ms: number) => setTimeout(fn, ms),
      clearTimer: (t: unknown) => clearTimeout(t as NodeJS.Timeout),
      ...d,
    } as any;
  }

  get current(): CamWall {
    return this.#wall;
  }

  /** A page shows the widget: start (or keep) polling and send the wall at once. */
  show(id: number, send: (w: CamWall) => void, sendLive: (l: CamLive | null) => void): void {
    const had = this.#viewers.get(id);
    if (had) {
      had.send = send;
      had.sendLive = sendLive;
    } else this.#viewers.set(id, { send, sendLive, live: null, org: null, token: 0, beat: null });
    this.#d.need?.(true);
    send(this.#wall);
    if (!this.#timer) void this.#poll();
  }

  /** The widget left the screen (or the page closed): its live view ends; with no page left, everything stops. */
  hide(id: number): void {
    const v = this.#viewers.get(id);
    if (!v) return;
    this.unwatch(id);
    this.#viewers.delete(id);
    if (this.#viewers.size) return;
    this.#stopAll();
    this.#d.need?.(false);
  }

  /** Signed out / another account: forget everything. */
  reset(): void {
    for (const id of this.#viewers.keys()) this.#end(id, 'signed-out');
    this.#orgs = null;
    this.#shotAt.clear();
    this.#wall = { status: this.#d.isSignedIn() ? 'loading' : 'signed-out', people: [], self: null, stale: false };
    this.#broadcast();
    if (this.#viewers.size) {
      this.#run++;
      if (this.#timer) this.#d.clearTimer(this.#timer);
      this.#timer = null;
      void this.#poll();
    }
  }

  #stopAll(): void {
    this.#run++;
    if (this.#timer) this.#d.clearTimer(this.#timer);
    this.#timer = null;
    // nothing on screen: drop the pictures too (they are only held for the screen)
    this.#shotAt.clear();
    this.#wall = { ...this.#wall, people: [], status: 'loading', stale: false };
    this.#unbind();
  }

  #broadcast(): void {
    for (const v of this.#viewers.values()) v.send(this.#wall);
  }

  async #poll(): Promise<void> {
    const run = ++this.#run;
    this.#timer = 'pending';
    try {
      await this.#refresh(run);
    } finally {
      if (run === this.#run && this.#viewers.size) this.#timer = this.#d.setTimer(() => void this.#poll(), LIST_MS);
      else if (run === this.#run) this.#timer = null;
    }
  }

  async #refresh(run: number): Promise<void> {
    const self = this.#d.selfCam?.() ?? null;
    if (!this.#d.isSignedIn()) {
      this.#set(run, { status: 'signed-out', people: [], self, stale: false });
      return;
    }
    const st = await this.#d.get('/telemetry/bodycam/status');
    if (run !== this.#run) return;
    if (!st) return this.#fail(run, 0, self);
    if (st.status === 401) return this.#set(run, { status: 'signed-out', people: [], self, stale: false });
    if (st.status === 200 && st.body?.enabled === false) return this.#set(run, { status: 'disabled', people: [], self, stale: false });
    const tags = await this.#tags();
    if (run !== this.#run) return;
    if (tags === 401) return this.#set(run, { status: 'signed-out', people: [], self, stale: false });
    if (typeof tags === 'number') return this.#fail(run, tags, self);
    if (!tags.length) return this.#set(run, { status: 'no-orgs', people: [], self, stale: false });

    const me = this.#d.selfId();
    const now = this.#d.now();
    const found = new Map<string, Omit<CamPerson, 'image' | 'ship' | 'vitals'>>();
    /** Orgs whose listing did not come: the HTTP status, 0 = no answer. */
    let failed: number | null = null;
    /** Orgs that refused: nobody from them may stay on screen. */
    const refused = new Set<string>();
    for (const tag of tags) {
      const r = await this.#d.get(`/telemetry/bodycam/org/${encodeURIComponent(tag)}`);
      if (run !== this.#run) return;
      if (!r) {
        failed ??= 0;
        continue;
      }
      if (r.status === 403) {
        refused.add(tag); // not a verified member of this org (any more): nothing from it
        continue;
      }
      if (r.status !== 200 || !r.body) {
        failed = r.status;
        continue;
      }
      for (const f of Array.isArray(r.body?.frames) ? r.body.frames : []) {
        const userId = typeof f?.userId === 'string' ? f.userId : null;
        const ageMs = Math.max(0, Number(f?.ageMs) || 0);
        if (!userId || userId === me || found.has(userId) || ageMs > CAM_STALE_MS) continue;
        found.set(userId, { userId, org: tag, username: String(f.username || 'Unknown player').slice(0, 64), ageMs, listedAt: now, canLive: f.live === true || f.allowLive === true });
      }
    }
    // Not "nobody is sharing": we could not find out.
    if (failed !== null && !found.size) return this.#fail(run, failed, self, refused);

    // Vitals only for people already listed (sharing their cam with you), and only from boards you may read.
    const vitals = found.size ? ((await this.#d.vitals?.([...new Set([...found.values()].map((p) => p.org))]).catch(() => null)) ?? new Map<string, CamVitals>()) : new Map<string, CamVitals>();
    if (run !== this.#run) return;
    const old = new Map(this.#wall.people.map((p) => [p.userId, p]));
    const people: CamPerson[] = [];
    for (const p of found.values()) {
      const at = now - p.ageMs;
      const prev = old.get(p.userId);
      let image = prev && prev.org === p.org ? prev.image : null;
      if (!image || (this.#shotAt.get(p.userId) ?? 0) < at - 1000) {
        const b = await this.#d.getBytes(`/telemetry/bodycam/org/${encodeURIComponent(p.org)}/${encodeURIComponent(p.userId)}/frame`);
        if (run !== this.#run) return;
        if (b?.status === 200 && b.bytes?.length) {
          image = jpeg(b.bytes);
          this.#shotAt.set(p.userId, at);
        } else if (b && (b.status === 404 || b.status === 403)) continue; // stopped or no longer allowed between the two calls
      }
      const v = vitals.get(p.userId) ?? null;
      people.push({ ...p, ship: v?.ship ?? '', image, vitals: v });
    }
    people.sort((a, b) => a.username.localeCompare(b.username));
    for (const id of [...this.#shotAt.keys()]) if (!found.has(id)) this.#shotAt.delete(id);
    this.#set(run, { status: 'ready', people, self, stale: failed !== null });
    // Someone no longer listed (stopped sharing, left the org, or the player left it): their live view ends too.
    for (const [id, v] of this.#viewers) if (v.live && !people.some((p) => p.userId === v.live!.userId && p.org === v.org)) this.#end(id, 'not-shared');
  }

  /** A listing that did not come (status 0 = no answer): the last people stay, marked stale. */
  #fail(run: number, status: number, self: SelfCam | null, refused: ReadonlySet<string> = new Set()): void {
    if (run !== this.#run) return;
    const had = this.#wall.people.filter((p) => !refused.has(p.org));
    for (const [id, v] of this.#viewers) if (v.live && v.org && refused.has(v.org)) this.#end(id, 'not-shared');
    this.#set(run, { status: had.length ? 'ready' : status ? 'server-error' : 'offline', people: had, self, stale: true, ...(status ? { httpStatus: status } : {}) });
  }

  #set(run: number, w: CamWall): void {
    if (run !== this.#run) return;
    this.#wall = w;
    this.#broadcast();
  }

  /** The player's orgs, or why not: the HTTP status, 0 = no answer. */
  async #tags(): Promise<string[] | number> {
    const now = this.#d.now();
    if (this.#orgs && now - this.#orgs.at < ORGS_MS) return this.#orgs.tags;
    const r = await this.#d.get('/overlay/my-orgs');
    if (!r) return this.#orgs?.tags ?? 0;
    if (r.status !== 200 || !Array.isArray(r.body?.orgs)) return this.#orgs?.tags ?? r.status;
    const tags = [...new Set(r.body.orgs.map((o: any) => o?.tag).filter((t: unknown): t is string => typeof t === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(t)))] as string[];
    this.#orgs = { at: now, tags };
    return tags;
  }

  // ---- live view ----

  #onFrame = (m: { userId?: string; frame?: Uint8Array | ArrayBuffer }) => {
    if (!m?.userId || !m.frame) return;
    const bytes = m.frame instanceof Uint8Array ? m.frame : new Uint8Array(m.frame);
    let url: string | null = null;
    for (const v of this.#viewers.values()) {
      if (!v.live || v.live.userId !== m.userId || v.live.status === 'ended' || v.live.status === 'error') continue;
      url ??= jpeg(bytes);
      v.live = { ...v.live, status: 'live', image: url, lastFrameAt: this.#d.now() };
      v.sendLive(v.live);
    }
  };
  #onEnded = (m: { userId?: string; reason?: string }) => {
    for (const [id, v] of this.#viewers) if (m?.userId && v.live?.userId === m.userId && v.live.status !== 'ended') this.#end(id, m.reason ?? 'stopped', false);
  };
  #onDisconnect = () => {
    for (const [id, v] of this.#viewers) if (v.live && (v.live.status === 'live' || v.live.status === 'connecting')) this.#end(id, 'disconnected', false);
  };

  #bind(s: CamSocket): void {
    if (this.#bound === s) return;
    this.#unbind();
    this.#bound = s;
    s.on('bodycamLiveFrame', this.#onFrame);
    s.on('bodycamLiveEnded', this.#onEnded);
    s.on('disconnect', this.#onDisconnect);
  }
  #unbind(): void {
    const s = this.#bound;
    if (!s) return;
    s.off('bodycamLiveFrame', this.#onFrame);
    s.off('bodycamLiveEnded', this.#onEnded);
    s.off('disconnect', this.#onDisconnect);
    this.#bound = null;
  }

  /** Start watching one listed person on this page (one at a time per page). */
  watch(id: number, userId: string): void {
    const v = this.#viewers.get(id);
    if (!v) return;
    const p = this.#wall.people.find((x) => x.userId === userId);
    this.unwatch(id);
    const set = (l: CamLive) => {
      v.live = l;
      v.sendLive(l);
    };
    if (!p) return set({ userId, status: 'error', image: null, lastFrameAt: null, message: LIVE_ENDED['not-shared'] });
    if (!p.canLive) return set({ userId, status: 'error', image: null, lastFrameAt: null, message: liveError('not available') });
    const s = this.#d.socket();
    if (!s?.connected) return set({ userId, status: 'error', image: null, lastFrameAt: null, message: 'Not connected. Try again in a moment.' });
    this.#bind(s);
    const token = ++this.#seq;
    v.token = token;
    v.org = p.org;
    set({ userId, status: 'connecting', image: null, lastFrameAt: null, message: '' });
    s.emit('bodycam_live_watch', { tag: p.org, userId }, (ack: any) => {
      if (v.token !== token || this.#viewers.get(id) !== v) {
        if (ack?.ok && !this.#watched(userId)) s.emit('bodycam_live_unwatch', { userId }); // stopped before the answer: never leave a watch behind
        return;
      }
      if (!ack?.ok) return this.#end(id, '', false, liveError(ack?.error), 'error');
      set({ ...v.live!, lastFrameAt: this.#d.now() }); // the stall clock starts now
      v.beat = this.#d.setTimer(function beat(this: BodycamWall) {
        if (v.token !== token) return;
        s.emit('bodycam_live_heartbeat', { userId }, (r: any) => {
          if (r && r.ok === false && v.token === token) this.#end(id, 'removed', false);
        });
        v.beat = this.#d.setTimer(beat.bind(this), HEARTBEAT_MS);
      }.bind(this), HEARTBEAT_MS);
    });
  }

  /** Stop this page's live view (tells the server, so the sharer's app stops capturing for it). */
  unwatch(id: number): void {
    const v = this.#viewers.get(id);
    if (!v?.live) return;
    const was = v.live;
    v.token = ++this.#seq;
    if (v.beat) this.#d.clearTimer(v.beat);
    v.beat = null;
    v.live = null;
    // another window on the same person keeps the stream: the server is told when the last one stops
    if ((was.status === 'connecting' || was.status === 'live') && !this.#watched(was.userId)) this.#bound?.emit('bodycam_live_unwatch', { userId: was.userId });
    v.org = null;
    v.sendLive(null);
    if (![...this.#viewers.values()].some((x) => x.live)) this.#unbind();
  }

  #watched(userId: string): boolean {
    return [...this.#viewers.values()].some((v) => v.live?.userId === userId && (v.live.status === 'connecting' || v.live.status === 'live'));
  }

  /** End a page's live view with a reason the player reads; `tell` = also ask the server to stop. */
  #end(id: number, reason: string, tell = true, message = LIVE_ENDED[reason] ?? 'The live view ended.', status: 'ended' | 'error' = 'ended'): void {
    const v = this.#viewers.get(id);
    if (!v?.live) return;
    const was = v.live;
    v.token = ++this.#seq;
    if (v.beat) this.#d.clearTimer(v.beat);
    v.beat = null;
    if (tell && (was.status === 'connecting' || was.status === 'live')) this.#bound?.emit('bodycam_live_unwatch', { userId: was.userId });
    v.live = { userId: was.userId, status, image: null, lastFrameAt: null, message };
    v.sendLive(v.live);
  }
}
