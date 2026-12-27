/**
 * The website view's stored data (filters, language) over restarts and sign-ins, in the built app on a
 * throwaway profile with a fake website and a fake API on the development port:
 *   xvfb-run -a node scripts/sign-in-check.mjs
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);
const listen = (s, p) => new Promise((r, j) => s.once('error', j).listen(p, '127.0.0.1', () => r(s.address().port)));
const site = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<div id="__nuxt">${q.url}</div>`));
const sitePort = await listen(site, 0);
let account = 'A';
let refreshes = 0;
let refuse = false;
const api = http.createServer((q, r) => {
  if (!q.url.startsWith('/api/auth/refresh')) return r.writeHead(404).end('{}');
  refreshes++;
  if (refuse) return r.writeHead(401, { 'content-type': 'application/json' }).end('{"message":"expired"}');
  r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: `tok-${account}-${refreshes}`, refresh_token: `ref-${account}`, user: { id: account, username: `Pilot${account}`, roles: ['user'] } }));
});
await listen(api, 5324); // fails when a development server is running: stop it first

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-signin-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
let app, log, port;
const until = async (what, fn, ms = 30_000) => {
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const start = async () => {
  log = '';
  app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: `http://127.0.0.1:${sitePort}` }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
};
const quit = async () => {
  const gone = new Promise((r) => app.once('exit', r));
  process.kill(app.pid, 'SIGTERM');
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  await sleep(500);
};
process.on('uncaughtException', (e) => { console.error(e, log?.slice(-1500)); try { process.kill(-app.pid, 'SIGKILL'); } catch {} process.exit(1); });
const on = async (re, expression) => {
  const t = await until(String(re), async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  const v = await new Promise((r) => (ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result?.result?.value); }), ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }))));
  ws.close();
  return v;
};
const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, SITE = new RegExp(`127\\.0\\.0\\.1:${sitePort}`);
const openProfile = async () => {
  await on(FEED, `window.voidlogTelemetry.open(null)`);
  await on(MAIN, `window.voidlogMainView.open('profile')`);
  await until('site', () => on(SITE, `document.readyState === 'complete' && location.protocol === 'http:'`));
  await sleep(800);
};
const kept = () => on(SITE, `localStorage.getItem('map-filters')`);
const user = (id) => JSON.stringify({ accessToken: `tok-${id}`, refreshToken: `ref-${id}`, user: { userId: id, username: `Pilot${id}`, roles: ['user'] } });

await start();
await openProfile();
await on(SITE, `localStorage.setItem('map-filters', 'guest')`);
await on(FEED, `window.logMonitorApi.authStoreTokens(${user('A')})`);
await sleep(2500);
check('signing in keeps what was set while signed out', (await kept()) === 'guest', await kept());
await on(SITE, `localStorage.setItem('map-filters', 'mine')`);
for (const n of ['second', 'third']) {
  await quit();
  const before = refreshes;
  await start();
  await until('refresh', () => refreshes > before);
  await sleep(1500);
  await openProfile();
  check(`${n} start, signed in: saved filters are still there`, (await kept()) === 'mine', await kept());
  check(`${n} start: the sign-in reached the site`, /tok-A/.test(await on(SITE, `document.cookie`)));
}

// Another account signs in on the website itself, which then keeps its own data.
account = 'B';
await on(SITE, `localStorage.setItem('map-filters', 'set by B'), window.electronAPI.updateTokens(${user('B')})`);
await sleep(1000);
const count = refreshes;
await on(FEED, `window.logMonitorApi.invoke('enhanced-auth:refresh')`);
await sleep(2500);
check('that refresh really ran', refreshes > count);
check('signed in on the website: a later refresh is no account change', (await kept()) === 'set by B', await kept());

// The sign-in has run out by the next start: nothing of that account may stay.
await quit();
refuse = true;
await start();
await sleep(5000);
await openProfile();
check('sign-in refused at start: the old account\'s data is gone', (await kept()) === null && !/tok-/.test(await on(SITE, `document.cookie`)), await kept());
await quit();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
