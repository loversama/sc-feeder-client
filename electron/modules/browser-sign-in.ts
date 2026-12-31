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
let waiting: { url: string; open: () => Promise<unknown> } | null = null;

export function cancelBrowserSignIn(): void {
  turn++;
  endWaiting?.();
  endWaiting = null;
  waiting = null;
}

/** The same page once more, for a player who closed it. False when no sign-in is waiting or the browser doesn't open. */
export async function openBrowserAgain(): Promise<boolean> {
  if (!waiting) return false;
  return waiting.open().then(() => true, () => false);
}

/** The address of that page, for a player whose browser we can't open. */
export const browserSignInUrl = (): string | null => waiting?.url ?? null;

/** What the browser shows once we have the code. It tells the website's tab, and takes the code out of its history. */
function page(site: string, nonce: string): string {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>VOIDLOG</title>
<meta name="viewport" content="width=device-width"><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0b0b0e;color:#a9a9b6;font:16px/1.5 Inter,system-ui,sans-serif}
main{box-sizing:border-box;width:100%;max-width:440px;padding:24px}
svg{display:block;margin-bottom:20px}
h1{margin:0 0 8px;font-size:30px;line-height:1.2;letter-spacing:-.02em;color:#fff}
p{margin:0}
</style>
<main><svg width="44" height="44" fill="none" stroke="#a5a5ff" stroke-width="2.5" aria-hidden="true"><path d="M11 23l8 8 15-18"/></svg><h1>Done. Back to VOIDLOG.</h1><p>This tab is no longer needed.</p></main>
<script nonce="${nonce}">history.replaceState(null,'','/');if(window.opener){window.opener.postMessage('voidlog-app-signed-in',${JSON.stringify(site)});setTimeout(()=>window.close(),1500)}</script>`;
}

export async function signInThroughBrowser(siteUrl: string, open: (url: string) => Promise<unknown>, waitMs = BROWSER_WAIT_MS, /** Given: we go on waiting when the browser doesn't open, the player can take the address there. */ notOpened?: () => void): Promise<BrowserAnswer> {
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
  // `with`: Discord was chosen here already, so the website doesn't ask again (one that doesn't know the word shows the choice)
  const url = `${siteUrl}/login/app?${new URLSearchParams({ port: String(port), challenge, state, with: 'discord' })}`;
  waiting = { url, open: () => open(url) };
  waiting.open().catch(() => (notOpened ? wanted() && notOpened() : end('no-browser')));
  const answer = await answered;
  clearTimeout(timer);
  if (wanted()) endWaiting = waiting = null;
  return answer;
}
