/**
 * Where a body cam wall runs in the app: it asks the main process (shared/telemetry/cams-host.ts). Gives useCamsWall
 * what the website gives it itself: a live connection, requests as the viewer, and the viewer's id.
 *
 * The connection is a new object after every return to the screen and after a change of account, so that the wall
 * starts over and nothing from before stays on it.
 */
import { onBeforeUnmount, onMounted, shallowRef } from 'vue';
import type { CamsBridge, CamsMessage } from '../../../shared/telemetry/cams-host';

/** A window that was hidden this long lets its subscriptions go. */
const HIDDEN_MS = 5_000;

export function bridgeSocket(bridge: CamsBridge, connected: boolean) {
  const listeners = new Map<string, Set<(data?: unknown) => void>>();
  let open = true;
  const socket = {
    connected,
    emit(event: string, ...args: any[]) {
      if (!open) return;
      const ack = typeof args[args.length - 1] === 'function' ? (args.pop() as (a: unknown) => void) : null;
      void bridge.emit(event, args[0], !!ack).then((a) => open && a != null && ack?.(a), () => undefined);
    },
    on(event: string, fn: (data?: unknown) => void) {
      (listeners.get(event) ?? listeners.set(event, new Set()).get(event)!).add(fn);
    },
    off(event: string, fn: (data?: unknown) => void) {
      listeners.get(event)?.delete(fn);
    },
  };
  return {
    socket,
    hear({ event, data }: CamsMessage) {
      if (!open) return;
      if (event === 'connect' || event === 'disconnect') socket.connected = event === 'connect';
      for (const fn of [...(listeners.get(event) ?? [])]) fn(data);
    },
    /** Nothing more is sent or heard. */
    close() {
      open = false;
      listeners.clear();
    },
  };
}

/** Requests as the viewer. A refusal throws with its HTTP status in `status`. */
export function bridgeRequests(bridge: CamsBridge) {
  const refused = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
  return {
    json: async (path: string): Promise<any> => {
      const r = await bridge.get(path);
      if (r.status !== 200 || r.data == null) throw refused(r.status);
      return r.data;
    },
    blob: async (path: string): Promise<Blob> => {
      const r = await bridge.bytes(path);
      if (r.status !== 200 || !r.bytes) throw refused(r.status);
      return new Blob([r.bytes as BlobPart], { type: 'image/jpeg' });
    },
  };
}

/** Call in the setup of the component that shows a wall, before useCamsWall. */
export function appCamsHost(bridge: CamsBridge) {
  const socket = shallowRef<ReturnType<typeof bridgeSocket>['socket'] | null>(null);
  let link: ReturnType<typeof bridgeSocket> | null = null;
  let self: string | null = null;
  let turn = 0;
  let hide: ReturnType<typeof setTimeout> | undefined;
  let stop: (() => void) | undefined;

  const leave = () => {
    turn++;
    link?.close();
    link = null;
    socket.value = null;
  };
  const release = () => {
    leave();
    void bridge.detach();
  };
  async function join() {
    leave();
    const mine = turn;
    const at = await bridge.attach();
    if (mine !== turn) return;
    self = at.selfId;
    link = bridgeSocket(bridge, at.connected);
    socket.value = link.socket;
  }
  const seen = () => {
    clearTimeout(hide);
    if (document.hidden) hide = setTimeout(release, HIDDEN_MS);
    else if (!link) void join();
  };

  onMounted(() => {
    stop = bridge.onMessage((m) => {
      if (m.event === 'reset') void join();
      else link?.hear(m);
    });
    document.addEventListener('visibilitychange', seen);
    if (!document.hidden) void join();
  });
  onBeforeUnmount(() => {
    clearTimeout(hide);
    document.removeEventListener('visibilitychange', seen);
    stop?.();
    release();
  });

  return { socket, ...bridgeRequests(bridge), selfId: () => self };
}
