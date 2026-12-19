/**
 * Does the player stay signed in while the website is open in the app? The built app on a throwaway profile, with the
 * REAL website and the REAL server on this PC (development ports 3001 and 5324), and a short access token life:
 *
 *   server:  JWT_ACCESS_EXPIRATION=20s, a test account
 *   app:     npm run build, then
 *   TEST_USER=alpha TEST_PASSWORD=... [SERVER_LOG=file] [END_LOGINS='shell command'] xvfb-run -a node scripts/stay-signed-in-check.mjs
 *
 * Passes when, after more than two token lives with the website in use: the app and the website are both signed in,
 * the server never refused a renewal, and the page never held the refresh token.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const API = 'http://localhost:5324/api';
const LIFE_S = Number(process.env.TOKEN_LIFE_S ?? 20);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra === '' ? '' : ` (${extra})`}`), ok || failed++);
const post = (p, body) => fetch(API + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-stay-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ guestModePreference: true, telemetryEnabled: false }));
let app, log = '', port;
const until = async (what, fn, ms = 90_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const start = async () => {
  log = '';
  const env = { ...process.env, NODE_ENV: 'development', CI: '1' };
  delete env.VOIDLOG_WEB_URL;
  app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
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
process.on('uncaughtException', (e) => { console.error(e.message); fs.writeFileSync(path.join(os.tmpdir(), 'vl-stay.log'), log); console.error(`app log: ${path.join(os.tmpdir(), 'vl-stay.log')}`); try { process.kill(-app.pid, 'SIGKILL'); } catch {} process.exit(1); });

/** A DevTools session on a page; keeps every request it sends to the API. */
const attach = async (re) => {
  const t = await until(String(re), async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const waiting = new Map(), requests = [];
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id) return waiting.get(d.id)?.(d.result);
    if (d.method === 'Network.responseReceived') requests.push({ url: d.params.response.url, status: d.params.response.status });
  });
  const send = (method, params = {}) => new Promise((r) => (waiting.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error');
    return r?.result?.value;
  };
  return { send, run, requests, close: () => ws.close() };
};
const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, SITE = /localhost:3001/;
const STORE = `document.querySelector('#__nuxt')?.__vue_app__?.config?.globalProperties?.$pinia?.state?.value?.auth`;
const API_CALL = `document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$apiFetch ?? document.querySelector('#__nuxt').__vue_app__.$nuxt.$apiFetch`;

const { user, access_token, refresh_token } = await post('/auth/login', { identifier: process.env.TEST_USER, password: process.env.TEST_PASSWORD, hostname: 'check', clientId: '00000000-0000-4000-8000-00000000cccc' }).then((r) => r.json());
if (!user) throw new Error('the test account could not sign in');

async function inUse(label) {
  const from = serverLog().length;
  const feed = await attach(FEED);
  await feed.run(`window.voidlogTelemetry.open(null)`);
  const main = await attach(MAIN);
  await main.run(`window.voidlogMainView.open('profile')`);
  const site = await attach(SITE);
  await site.send('Network.enable');
  await until('the website is signed in', () => site.run(`!!(${STORE}?.user && ${STORE}?.accessToken)`));
  check(`${label}: the website is signed in`, true);
  let good = 0;
  const bad = {};
  for (const end = Date.now() + LIFE_S * 2600; Date.now() < end; await sleep(8000)) { // stay below the rate limit of the server
    const r = await site.run(`Promise.allSettled(Array.from({ length: 7 }, () => (${API_CALL})('/activity/me/sharing'))).then((all) => all.map((x) => (x.status === 'fulfilled' ? 0 : x.reason?.status ?? x.reason?.response?.status ?? String(x.reason)))) `);
    for (const s of r) s ? (bad[s] = (bad[s] ?? 0) + 1) : good++;
  }
  check(`${label}: every request of the website worked, over more than two token lives`, !Object.keys(bad).length && good >= 35, `${good} worked, failed: ${JSON.stringify(bad)}`);
  const held = await site.run(`JSON.stringify([document.cookie, Object.entries(localStorage), Object.entries(sessionStorage), ${STORE}])`);
  check(`${label}: the page never holds a refresh token`, !held.includes('refresh_token=') && !/"refreshToken":"[^"]/.test(held));
  check(`${label}: no request was refused`, !site.requests.some((r) => r.status === 401), site.requests.filter((r) => r.status === 401).length);
  const status = await feed.run(`window.logMonitorApi.authGetStatus()`);
  check(`${label}: the app is signed in`, status.isAuthenticated === true && status.loginLost === false);
  check(`${label}: the website is still signed in`, await site.run(`!!(${STORE}?.user && ${STORE}?.accessToken)`));
  if (process.env.SERVER_LOG) check(`${label}: the website's live connection is signed in`, liveSince(from) > 0);
  return { feed, main, site };
}
/** The server names the player on each live connection of the website in its log. */
const serverLog = () => (process.env.SERVER_LOG ? fs.readFileSync(process.env.SERVER_LOG, 'utf8') : '');
const liveSince = (from) => (serverLog().slice(from).match(/FRONTEND connection SUCCESS - User authenticated/g) ?? []).length;

await start();
let feed = await attach(FEED);
await feed.run(`window.logMonitorApi.authStoreTokens(${JSON.stringify({ accessToken: access_token, refreshToken: refresh_token, user: { ...user, userId: user.id } })})`);
await sleep(1500);
await inUse('first run');

await quit();
await start();
await until('signed in again', async () => (await (await attach(FEED)).run(`window.logMonitorApi.authGetStatus()`)).isAuthenticated);
check('after a restart the app is signed in', true);
const second = await inUse('second run');

// The server ends every login of this player: now it is really over, and the app says so.
if (process.env.END_LOGINS) {
  await new Promise((r) => spawn('bash', ['-c', process.env.END_LOGINS], { stdio: 'inherit' }).once('exit', r));
  await until('the app notices', async () => (await second.feed.run(`window.logMonitorApi.authGetStatus()`)).loginLost, LIFE_S * 3000);
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await second.feed.send('Page.captureScreenshot')).data, 'base64'));
  check('a login the server has ended is said out loud', /You're signed out/.test(await second.feed.run(`document.body.innerText`)));
}
await quit();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
