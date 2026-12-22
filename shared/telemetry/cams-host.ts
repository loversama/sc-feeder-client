/**
 * The bridge between the app's body cam walls (Org, Party, Cams) and the main process
 * (electron/modules/telemetry/page-cams-host.ts). The page runs the same rules as the website; the main process
 * holds the sign-in, the one /frontend connection, and lets through only what is listed there.
 */
export type CamsAnswer = { status: number; data: unknown };
export type CamsBytes = { status: number; bytes: Uint8Array | null };

/** `connect` / `disconnect` speak of the connection; `reset` = another account, forget everything. */
export type CamsMessage = { event: string; data?: unknown };

export type CamsBridge = {
  attach: () => Promise<{ connected: boolean; selfId: string | null }>;
  detach: () => Promise<void>;
  /** With `ack`, resolves with the server's answer (null: none came). */
  emit: (event: string, payload: unknown, ack: boolean) => Promise<unknown>;
  get: (path: string) => Promise<CamsAnswer>;
  bytes: (path: string) => Promise<CamsBytes>;
  onMessage: (fn: (m: CamsMessage) => void) => () => void;
};
