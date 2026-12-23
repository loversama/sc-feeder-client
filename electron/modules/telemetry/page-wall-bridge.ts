/**
 * The body cam wall's way to the server. The wall runs in the page with the website's own rules; this process only
 * asks for it, with the player's login, so the token never leaves here. Only the routes and events listed below.
 * The main window and the pop-out share one socket, so a room or a live view is left when nobody holds it any more.
 * Pure: HTTP, the socket and timers are injected.
 */
import type { CamSocket } from './page-bodycams';
import { createWallBundle } from './wall-bundle';

export type WallSocketState = { connected: boolean; /** The viewer's own account id. */ selfId: string | null };
export type WallViewer = { id: number; send: (event: string, data: unknown) => void };

export type WallBridgeDeps = {
  isSignedIn: () => boolean;
  selfId?: () => string | null;
  get: (path: string) => Promise<{ status: number; body: any } | null>;
  getBytes: (path: string) => Promise<{ status: number; bytes: Uint8Array | null } | null>;
  /** The /frontend socket while it is connected. */
  socket: () => CamSocket | null;
  /** The connection is opened while a window shows a wall, and closed with the last. */
  need?: (needed: boolean) => void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
  /** Once, for the bundled board updates. */
  after?: (fn: () => void, ms: number) => unknown;
  cancel?: (t: unknown) => void;
};

const TAG = '[A-Za-z0-9_-]{1,32}';
const ID = '[A-Za-z0-9_-]{1,64}';
const JSON_ROUTES = [
  /^\/overlay\/my-orgs$/,
  /^\/telemetry\/board\/party$/,
  /^\/telemetry\/bodycam\/party$/,
  new RegExp(`^/telemetry/bodycam/org/${TAG}$`),
  new RegExp(`^/starmap/people\\?scope=(party|org&tag=${TAG})$`),
];
const BYTE_ROUTES = [new RegExp(`^/telemetry/bodycam/(party|org/${TAG})/${ID}/frame$`)];

export const allowedPath = (path: unknown, bytes: boolean): path is string =>
  typeof path === 'string' && (bytes ? BYTE_ROUTES : JSON_ROUTES).some((r) => r.test(path));

/** What the server may tell the wall. */
export const WALL_EVENTS = [
  'telemetryBoard', 'telemetryBoardUpdate', 'telemetryBoardShips', 'telemetryBoardContracts',
  'overlay_roster', 'overlay_party', 'overlay_party_available',
  'bodycamUpdated', 'bodycamCleared', 'bodycamLiveFrame', 'bodycamLiveEnded',
] as const;

/** How often the socket is looked at: it is replaced on a new login. */
const LOOK_MS = 1000;

type Holds = { rooms: Set<string>; watches: Set<string>; visible: boolean };

const str = (x: unknown, re: RegExp): string | null => (typeof x === 'string' && re.test(x) ? x : null);
const tagRe = new RegExp(`^${TAG}$`);
const idRe = new RegExp(`^${ID}$`);

export function createWallBridge(d: WallBridgeDeps) {
  const setTimer = d.setTimer ?? ((fn: () => void, ms: number) => setInterval(fn, ms));
  const clearTimer = d.clearTimer ?? ((t: unknown) => clearInterval(t as NodeJS.Timeout));
  const viewers = new Map<number, WallViewer & Holds>();
  let bound: CamSocket | null = null;
  let timer: unknown = null;
  const bundle = createWallBundle(
    (messages) => {
      for (const v of viewers.values()) messages.length > 1 ? v.send('bundle', messages) : v.send(...messages[0]);
    },
    d.after ?? ((fn, ms) => setTimeout(fn, ms)),
    d.cancel ?? ((t) => clearTimeout(t as NodeJS.Timeout)),
  );
  const listeners: Array<[string, (data: any) => void]> = WALL_EVENTS.map((event) => [
    event,
    (data: any) => {
      if (event !== 'bodycamLiveFrame') return bundle.add(event, data);
      // A live picture goes only to the windows that asked for that person, and never waits.
      for (const v of viewers.values()) if (v.watches.has(`${data?.userId}`)) v.send(event, data);
    },
  ]);

  const tellAll = (event: string) => {
    for (const v of viewers.values()) v.send(event, undefined);
  };
  /** The connection went: the server has dropped every room and live view with it. */
  const dropped = () => {
    bundle.clear();
    for (const v of viewers.values()) {
      v.rooms.clear();
      v.watches.clear();
    }
    tellAll('disconnect');
  };
  function look(): void {
    const now = d.socket();
    if (now === bound) return;
    if (bound) {
      for (const [ev, fn] of listeners) bound.off(ev, fn);
      dropped();
    }
    bound = now;
    if (!bound) return;
    for (const [ev, fn] of listeners) bound.on(ev, fn);
    tellAll('connect'); // the wall asks for its board again
  }

  const held = (kind: 'rooms' | 'watches', key: string) => [...viewers.values()].some((v) => v[kind].has(key));
  // No argument that is not there: an `undefined` at the end travels as null, and the server then reads the whole
  // list as the message (an org board answers "bad scope", a live view is never left).
  const send = (event: string, ...args: unknown[]) => (bound?.emit as ((...a: unknown[]) => void) | undefined)?.apply(bound, [event, ...args.filter((a) => a !== undefined)]);

  function leaveRoom(v: Holds, key: string): void {
    if (!v.rooms.delete(key) || held('rooms', key)) return;
    if (key === 'party') send('unsubscribe_party_board', undefined);
    else send('unsubscribe_telemetry_board', { scope: 'org', tag: key.slice(4) });
  }
  function endWatch(v: Holds, userId: string): void {
    if (v.watches.delete(userId) && !held('watches', userId)) send('bodycam_live_unwatch', { userId });
  }

  return {
    /** A window shows the wall. Returns whether the server can be reached now. */
    open(viewer: WallViewer): WallSocketState {
      const had = viewers.get(viewer.id);
      if (had) had.send = viewer.send;
      else viewers.set(viewer.id, { ...viewer, rooms: new Set(), watches: new Set(), visible: true });
      d.need?.(true);
      if (timer === null) timer = setTimer(look, LOOK_MS);
      look();
      return { connected: !!bound, selfId: d.selfId?.() ?? null };
    },

    close(id: number): void {
      const v = viewers.get(id);
      if (!v) return;
      for (const key of [...v.rooms]) leaveRoom(v, key);
      for (const userId of [...v.watches]) endWatch(v, userId);
      viewers.delete(id);
      if (viewers.size) return;
      if (timer !== null) clearTimer(timer);
      timer = null;
      if (bound) for (const [ev, fn] of listeners) bound.off(ev, fn);
      bound = null;
      bundle.clear();
      d.need?.(false);
    },

    /** Another account: nothing of the last one stays. */
    reset(): void {
      bundle.clear();
      for (const v of [...viewers.values()]) {
        v.send('reset', undefined);
        this.close(v.id);
      }
    },

    async get(path: unknown): Promise<{ status: number; body: any } | null> {
      if (!d.isSignedIn()) return { status: 401, body: null };
      return allowedPath(path, false) ? d.get(path) : null;
    },
    async getBytes(path: unknown): Promise<{ status: number; bytes: Uint8Array | null } | null> {
      return d.isSignedIn() && allowedPath(path, true) ? d.getBytes(path) : null;
    },

    /** One of the wall's messages to the server. Resolves with the server's answer, where it gives one. */
    emit(id: number, event: unknown, payload: any): Promise<any> {
      look();
      const v = viewers.get(id);
      if (!v || !bound || !d.isSignedIn()) return Promise.resolve(null);
      const answer = (ev: string, data: unknown) => new Promise<any>((done) => send(ev, data, done));
      const tag = str(payload?.tag, tagRe);
      const userId = str(payload?.userId, idRe);
      switch (event) {
        case 'subscribe_telemetry_board':
          if (!tag) break;
          v.rooms.add(`org:${tag}`);
          send(event, { scope: 'org', tag });
          break;
        case 'unsubscribe_telemetry_board':
          if (tag) leaveRoom(v, `org:${tag}`);
          break;
        case 'subscribe_party_board':
          v.rooms.add('party');
          return answer(event, undefined);
        case 'unsubscribe_party_board':
          leaveRoom(v, 'party');
          break;
        case 'bodycam_live_watch': {
          if (!userId || (!tag && payload?.party !== true)) break;
          v.watches.add(userId);
          return answer(event, { ...(tag ? { tag } : { party: true }), userId, room: true }).then((a) => {
            if (!a?.ok) v.watches.delete(userId);
            return a;
          });
        }
        case 'bodycam_live_unwatch':
          if (userId) endWatch(v, userId);
          break;
        case 'bodycam_live_heartbeat': {
          v.visible = payload?.visible === true;
          const anyone = [...viewers.values()].some((x) => x.visible);
          // A hidden window holds nothing; while another one still looks, only its own views end.
          if (!v.visible) for (const u of [...v.watches]) anyone ? endWatch(v, u) : v.watches.delete(u);
          const focus = v.visible ? str(payload?.focus, idRe) : null;
          return answer(event, { visible: anyone, ...(focus ? { focus } : {}) });
        }
      }
      return Promise.resolve(null);
    },
  };
}
