/** Only what live-link.ts and display/link.ts use of `ws` (its own types are not installed). */
declare module 'ws' {
  const WebSocket: new (url: string, options: object) => import('./modules/live-link').LiveSocket;
  export default WebSocket;
  /** One connection of a server. */
  export interface WebSocket {
    readonly OPEN: number;
    readonly readyState: number;
    readonly bufferedAmount: number;
    send(data: string | Uint8Array): void;
    ping(): void;
    close(code?: number, reason?: string): void;
    terminate(): void;
    on(event: 'message', cb: (data: Buffer, binary: boolean) => void): void;
    on(event: 'close' | 'pong' | 'error', cb: () => void): void;
  }
  export class WebSocketServer {
    constructor(options: object);
    handleUpgrade(req: import('node:http').IncomingMessage, socket: import('node:stream').Duplex, head: Buffer, done: (ws: WebSocket) => void): void;
    close(): void;
  }
}
