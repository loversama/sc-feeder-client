/**
 * The wall's host in the app: the same calls as on the website, asked through the main process. The website does not
 * use this file.
 */
import { onBeforeUnmount, shallowRef } from 'vue';
import type { SocketLike } from './rules/feed';
import type { WallHost } from './useCamsWall';

export type WallApi = {
  open(): Promise<{ connected: boolean; selfId: string | null }>;
  close(): void;
  get(path: string): Promise<{ status: number; body: any } | null>;
  bytes(path: string): Promise<{ status: number; bytes: Uint8Array | null } | null>;
  emit(event: string, payload: unknown): Promise<any>;
  onEvent(cb: (event: string, data: unknown) => void): () => void;
};

function refused(status: number) {
  return Object.assign(new Error(status ? `HTTP ${status}` : 'no answer'), { status });
}

/** Walls in this window: changing tabs, the new one may open before the old one has gone. */
let walls = 0;

/** A socket as the wall's rules know it, over the bridge. */
export function bridgeSocket(api: WallApi) {
  const on = new Map<string, Set<(data?: any) => void>>();
  let connected = false;
  const fire = (event: string, data?: unknown) => {
    if (event === 'connect') connected = true;
    if (event === 'disconnect') connected = false;
    for (const fn of [...(on.get(event) ?? [])]) fn(data);
  };
  const stop = api.onEvent(fire);
  const socket: SocketLike = {
    get connected() {
      return connected;
    },
    emit(event, ...args) {
      const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as (a: unknown) => void) : null;
      void api.emit(event, args[0]).then((answer) => {
        if (ack && answer !== null) ack(answer);
      });
    },
    on(event, fn) {
      let set = on.get(event);
      if (!set) on.set(event, (set = new Set()));
      set.add(fn);
    },
    off(event, fn) {
      on.get(event)?.delete(fn);
    },
  };
  return {
    socket,
    async open() {
      walls++;
      const state = await api.open();
      if (state.connected) connected = true;
      return state;
    },
    stop() {
      stop();
      if (--walls <= 0) api.close();
    },
  };
}

/** For a component: the host, its socket set once the main process has answered. */
export function useAppWallHost(api: WallApi): WallHost {
  let self: string | null = null;
  const socket = shallowRef<SocketLike | null>(null);
  const bridge = bridgeSocket(api);
  let gone = false;
  void bridge.open().then((state) => {
    self = state.selfId;
    if (!gone) socket.value = bridge.socket;
  });
  onBeforeUnmount(() => {
    gone = true;
    bridge.stop();
  });
  return {
    socket,
    async json(path) {
      const r = await api.get(path);
      if (!r || r.status >= 300) throw refused(r?.status ?? 0);
      return r.body;
    },
    async blob(path) {
      const r = await api.bytes(path);
      if (!r || r.status >= 300 || !r.bytes) throw refused(r?.status ?? 0);
      return new Blob([r.bytes as BlobPart], { type: 'image/jpeg' });
    },
    selfId: () => self,
  };
}
