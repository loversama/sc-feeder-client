// The little of `ws` the app uses itself (live-link.ts says what a socket does).
declare module 'ws' {
  const WebSocket: new (url: string, options: object) => import('./modules/live-link').LiveSocket;
  export default WebSocket;
}
