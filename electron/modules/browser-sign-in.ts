/**
 * Signing in through the player's own browser (RFC 8252 with PKCE S256). We listen on 127.0.0.1 for one answer, open
 * the website with our challenge and state, and get a one-use code back. One sign-in at a time: beginning another,
 * cancelling or closing the sign-in window ends the one that waits. No Electron here, so it can be tested.
 */
import { createHash, randomBytes } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export const BROWSER_WAIT_MS = 5 * 60_000;

export type BrowserAnswer =
  | { kind: 'code'; code: string; verifier: string; /** false once cancelled or replaced */ wanted: () => boolean }
  | { kind: 'cancelled' | 'timeout' | 'no-browser' };

let turn = 0;
let endWaiting: (() => void) | null = null;

export function cancelBrowserSignIn(): void {
  turn++;
  endWaiting?.();
  endWaiting = null;
}

/** What the browser shows once we have the code. It tells the website's tab, and takes the code out of its history. */
function page(site: string, nonce: string): string {
  return `<!doctype html><meta charset="utf-8"><title>VOIDLOG</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#111;color:#eee;font:16px system-ui,sans-serif}</style>
<p>Done. Back to VOIDLOG.</p>
<script nonce="${nonce}">history.replaceState(null,'','/');if(window.opener)window.opener.postMessage('voidlog-app-signed-in',${JSON.stringify(site)})</script>`;
}

export async function signInThroughBrowser(siteUrl: string, open: (url: string) => Promise<unknown>, waitMs = BROWSER_WAIT_MS): Promise<BrowserAnswer> {
  cancelBrowserSignIn();
  const mine = turn;
  const wanted = () => mine === turn;
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const state = randomBytes(32).toString('base64url');
  const site = new URL(siteUrl).origin;

  let finish!: (a: BrowserAnswer) => void;
  const answered = new Promise<BrowserAnswer>((done) => (finish = done));
  let host = '';
  let taken = false;
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const code = url.searchParams.get('code') ?? '';
    const ours = !taken && req.method === 'GET' && req.headers.host === host && url.pathname === '/'
      && url.searchParams.get('state') === state && /^[A-Za-z0-9_-]{43}$/.test(code);
    if (!ours) {
      res.writeHead(404, { connection: 'close' }).end();
      return;
    }
    taken = true;
    const nonce = randomBytes(16).toString('base64');
    res.writeHead(200, {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; frame-ancestors 'none'`,
      'cache-control': 'no-store',
      'referrer-policy': 'no-referrer',
      connection: 'close',
    });
    res.end(page(site, nonce));
    server.close();
    finish({ kind: 'code', code, verifier, wanted });
  });
  const stop = () => {
    server.close();
    server.closeAllConnections();
  };

  await new Promise<void>((done, failed) => {
    server.once('error', failed);
    server.listen(0, '127.0.0.1', done);
  });
  if (!wanted()) {
    stop();
    return { kind: 'cancelled' };
  }
  const { port } = server.address() as AddressInfo;
  host = `127.0.0.1:${port}`;
  const end = (kind: 'cancelled' | 'timeout' | 'no-browser') => {
    stop();
    finish({ kind });
  };
  endWaiting = () => end('cancelled');
  const timer = setTimeout(() => end('timeout'), waitMs);
  open(`${siteUrl}/login/app?${new URLSearchParams({ port: String(port), challenge, state })}`).catch(() => end('no-browser'));
  const answer = await answered;
  clearTimeout(timer);
  if (wanted()) endWaiting = null;
  return answer;
}
