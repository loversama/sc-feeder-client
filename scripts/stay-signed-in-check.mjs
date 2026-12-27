/**
 * Does the player stay signed in while the website is open in the app? The built app on a throwaway profile, with the
 * REAL website and the REAL server on this PC (development ports 3001 and 5324), and a short access token life:
 *
 *   server:  JWT_ACCESS_EXPIRATION=20s, a test account
 *   website: nuxt dev on :3001 with NUXT_PUBLIC_API_BASE=http://localhost:5324
 *   app:     npm run build, then
 *   TEST_USER=alpha TEST_PASSWORD=... [SERVER_LOG=file] [END_LOGINS='shell command'] xvfb-run -a node scripts/stay-signed-in-check.mjs
 *
 * Steps: first open of Map, Profile and Events; the refresh_token cookie an earlier version left in the website view is
 * put back; restart; the three pages again; more than two token lives of the website in use; the three pages again.
 * Every request the website makes is recorded (address and status only, never headers or bodies) and every one that
 * did not succeed is listed. Passes when the pages are signed in with no prompt every time, the old cookie is gone and
 * never sent, the site never renewed with the server itself, and no request was refused.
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
const tmp = process.env.CHECK_TMP ?? os.tmpdir();

const dir = fs.mkdtempSync(path.join(tmp, 'vl-stay-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
let app, log = '', port, inspector;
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
  app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--inspect=0'], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  inspector = await until('main-process inspector', () => log.match(/Debugger listening on (ws:\/\/127\.0\.0\.1:\d+\/[\w-]+)/)?.[1]);
};
const quit = async () => {
  const gone = new Promise((r) => app.once('exit', r));
  process.kill(app.pid, 'SIGTERM');
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  await sleep(500);
};
const keepLog = () => {
  const file = path.join(tmp, 'vl-stay.log');
  fs.writeFileSync(file, log.replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, '<token>'));
  return file;
};
process.on('uncaughtException', (e) => { console.error(e.message); console.error(`app log: ${keepLog()}`); try { process.kill(-app.pid, 'SIGKILL'); } catch {} process.exit(1); });

/** Every web session of the app (electron/modules/refresh-cookies.ts) and the default one. */
const SESSIONS = ['default', 'persist:attached-webcontent', 'persist:logmonitorweb', 'persist:authenticated-webcontent', 'persist:webcontents-auth', 'persist:enhanced-webcontent', 'persist:embedded-webcontent'];
/** Run `body` (an async function of electron's `session` and the session names) in the app's main process. */
async function inMain(body, arg) {
  const ws = new WebSocket(inspector);
  await new Promise((r) => ws.on('open', r));
  const answer = new Promise((r) => ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result); }));
  const expression = `(async () => { const { session } = require('electron'); const of = (n) => (n === 'default' ? session.defaultSession : session.fromPartition(n)); return await (${body})(of, ${JSON.stringify(SESSIONS)}, ${JSON.stringify(arg ?? null)}); })()`;
  ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, includeCommandLineAPI: true } }));
  const r = await Promise.race([answer, sleep(20_000).then(() => null)]);
  ws.close();
  if (!r || r.exceptionDetails) throw new Error(`main process: ${r?.exceptionDetails?.exception?.description ?? 'no answer'}`);
  return r.result.value;
}
/** In each session, how many refresh_token cookies there are (values never leave the app). */
const refreshCookiesBySession = () => inMain(`async (of, names) => Object.fromEntries(await Promise.all(names.map(async (n) => [n, (await of(n).cookies.get({ name: 'refresh_token' })).length])))`);

/** Address without query (a query may name a place). */
const where = (url) => { try { const u = new URL(url); return `${u.host}${u.pathname}`; } catch { return 'unreadable'; } };

/** A DevTools session on a page; with `net`, keeps the outcome of every request (address, method, status or error). */
const attach = async (re, { net = false } = {}) => {
  const t = await until(String(re), async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const waiting = new Map(), requests = new Map();
  const req = (rid) => requests.get(rid) ?? requests.set(rid, { rid }).get(rid);
  ws.on('message', (m) => {
    const d = JSON.parse(m);
    if (d.id) return waiting.get(d.id)?.(d.result ?? { error: d.error });
    const p = d.params;
    if (d.method === 'Network.requestWillBeSent') Object.assign(req(p.requestId), { url: p.request.url, method: p.request.method, type: p.type, at: Date.now() });
    if (d.method === 'Network.requestWillBeSentExtraInfo') {
      const cookie = Object.entries(p.headers ?? {}).find(([k]) => k.toLowerCase() === 'cookie')?.[1] ?? '';
      // Only whether it was there, never the value.
      if (/(^|;\s*)refresh_token=/.test(cookie)) req(p.requestId).sentRefreshCookie = true;
    }
    if (d.method === 'Network.responseReceived') req(p.requestId).status = p.response.status;
    if (d.method === 'Network.loadingFinished') req(p.requestId).done = true;
    if (d.method === 'Network.loadingFailed') Object.assign(req(p.requestId), { error: p.errorText, canceled: !!p.canceled, blocked: p.blockedReason });
  });
  const send = (method, params = {}) => new Promise((r, no) => {
    const n = ++id;
    const t = setTimeout(() => (waiting.delete(n), no(new Error(`no answer to ${method}`))), 45_000);
    waiting.set(n, (v) => (clearTimeout(t), r(v)));
    ws.send(JSON.stringify({ id: n, method, params }));
  });
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'page error');
    return r?.result?.value;
  };
  if (net) await send('Network.enable');
  return { send, run, requests, close: () => ws.close() };
};
const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, SITE = /localhost:3001/;
const NUXT = `document.querySelector('#__nuxt')?.__vue_app__`;
const STORE = `${NUXT}?.config?.globalProperties?.$pinia?.state?.value?.auth`;
/** On the Map page the sign-in prompt is in the People tab: open it. */
const PEOPLE_TAB = `(() => { const t = [...document.querySelectorAll('[role=tab], button')].find((e) => /^People\\b|^People\\d*$/.test(e.textContent.trim())); t?.click(); return !!t; })()`;
const API_CALL = `(${NUXT}.config.globalProperties.$apiFetch ?? ${NUXT}.$nuxt.$apiFetch)`;

/**
 * Every request since `from` that did not succeed, grouped: "GET localhost:5324/api/x -> 404" and so on. Requests
 * with no outcome yet (still loading, or dropped by the next page load without an event) are only counted.
 */
function unsuccessful(site, from = 0) {
  const out = {};
  for (const r of site.requests.values()) {
    if (!r.url || (r.at ?? 0) < from) continue;
    const ok = r.status !== undefined && r.status < 400 && !r.error;
    if (ok) continue;
    if (r.status === undefined && !r.error) {
      out['(no outcome: still loading or dropped by the next page)'] = (out['(no outcome: still loading or dropped by the next page)'] ?? 0) + 1;
      continue;
    }
    const what = `${r.method} ${where(r.url)} -> ${r.error ? `${r.error}${r.canceled ? ' (canceled)' : ''}${r.blocked ? ` (${r.blocked})` : ''}` : r.status ?? 'no answer'}`;
    out[what] = (out[what] ?? 0) + 1;
  }
  return out;
}
const show = (label, bad) => {
  const lines = Object.entries(bad);
  console.log(`  ${label}: ${lines.length ? 'requests that did not succeed:' : 'every request succeeded'}`);
  for (const [what, n] of lines) console.log(`    ${n} x ${what}`);
};

const { user, refresh_token: oldCookie } = await post('/auth/login', { identifier: process.env.TEST_USER, password: process.env.TEST_PASSWORD, hostname: 'check-old', clientId: '00000000-0000-4000-8000-00000000cccd' }).then((r) => r.json());
const { access_token, refresh_token } = await post('/auth/login', { identifier: process.env.TEST_USER, password: process.env.TEST_PASSWORD, hostname: 'check', clientId: '00000000-0000-4000-8000-00000000cccc' }).then((r) => r.json());
if (!user || !access_token) throw new Error('the test account could not sign in');

/** Open each page the way the player does, as a full load, and check it is signed in with no prompt. */
async function pages(label, main, site) {
  for (const section of ['map', 'profile', 'events']) {
    const from = Date.now();
    await main.run(`window.voidlogMainView.open(${JSON.stringify(section)})`);
    const want = { map: '/map', profile: '/user/', events: '/events' }[section];
    await until(`${section} loaded`, () => site.run(`location.pathname.startsWith('${want}') && document.readyState === 'complete' && !!${NUXT}`), 60_000).catch(() => null);
    const signedIn = await until(`${label} ${section} signed in`, () => site.run(`(${STORE})?.user?.username === ${JSON.stringify(user.username)}`), 30_000).catch(() => false);
    await sleep(section === 'map' ? 4000 : 1500); // let the page make its calls
    if (section === 'map' && !(await until('People tab', () => site.run(PEOPLE_TAB), 20_000).catch(() => false))) console.log(`  note: ${label}: the Map page's People tab was not found, so its sign-in prompt was not looked at`);
    if (section === 'map') await sleep(1500);
    const page = await site.run(`({ path: location.pathname, text: document.body.innerText })`);
    const prompt = /\bLog ?in\b|\bSign ?in\b/i.test(page.text) || page.path.startsWith('/login');
    const me = await site.run(`${API_CALL}('/auth/profile').then((p) => p?.username ?? p?.user?.username ?? null, (e) => 'error ' + (e?.status ?? e?.response?.status ?? e))`);
    check(`${label}: ${section} page (${page.path}) is signed in, no sign-in prompt`, page.path.startsWith(want) && signedIn && !prompt && me === user.username, `store ${signedIn}, prompt ${prompt}, profile call ${me}`);
    show(`${label} ${section}`, unsuccessful(site, from));
  }
}

/** The website in use for more than two token lives. */
async function inUse(label, site) {
  const from = Date.now();
  let good = 0;
  const bad = {};
  for (const end = Date.now() + LIFE_S * 2600; Date.now() < end; await sleep(8000)) { // stay below the rate limit of the server
    const r = await site.run(`Promise.allSettled(Array.from({ length: 7 }, () => ${API_CALL}('/auth/profile'))).then((all) => all.map((x) => (x.status === 'fulfilled' ? 0 : x.reason?.status ?? x.reason?.response?.status ?? String(x.reason))))`);
    for (const s of r) s ? (bad[s] = (bad[s] ?? 0) + 1) : good++;
  }
  check(`${label}: every call of the website worked, over more than two token lives`, !Object.keys(bad).length && good >= 35, `${good} worked, failed: ${JSON.stringify(bad)}`);
  show(`${label} (network)`, unsuccessful(site, from));
}

async function noRefreshHeld(label, feed, site) {
  const held = await site.run(`JSON.stringify([document.cookie, Object.entries(localStorage), Object.entries(sessionStorage), ${STORE}])`);
  check(`${label}: the page never holds a refresh token`, !held.includes('refresh_token=') && !/"refreshToken":"[^"]/.test(held));
  const jar = (await site.send('Network.getAllCookies'))?.cookies ?? [];
  check(`${label}: no refresh_token cookie in the website view`, !jar.some((c) => c.name === 'refresh_token'), jar.filter((c) => c.name === 'refresh_token').map((c) => c.domain).join(','));
  const all = [...site.requests.values()];
  // The live connection (/socket.io/) is signed in by the app on the way out with its current token (site-login.ts):
  // that one is expected, and not visible here anyway. Every other request must go without the cookie.
  const sent = all.filter((r) => r.sentRefreshCookie && !r.url?.includes('/socket.io/'));
  check(`${label}: the website never sent a refresh_token cookie`, !sent.length, `${sent.length} requests, e.g. ${[...new Set(sent.map((r) => where(r.url)))].slice(0, 3).join(', ')}`);
  const renewals = all.filter((r) => /\/api\/auth\/refresh$/.test(where(r.url)));
  check(`${label}: the website never renewed with the server itself`, !renewals.length, renewals.length);
  check(`${label}: no request was refused`, !all.some((r) => r.status === 401), all.filter((r) => r.status === 401).map((r) => where(r.url)).join(', '));
  const status = await feed.run(`window.logMonitorApi.authGetStatus()`);
  check(`${label}: the app is signed in`, status.isAuthenticated === true && status.loginLost === false);
}
/** The server names the player on each live connection of the website in its log. */
const serverLog = () => (process.env.SERVER_LOG ? fs.readFileSync(process.env.SERVER_LOG, 'utf8') : '');
const liveSince = (from) => (serverLog().slice(from).match(/FRONTEND connection SUCCESS - User authenticated/g) ?? []).length;
/** Live connections of the website the server refused (it names the reason, never the token beyond 10 characters). */
/** Renewals the server got from the website view (a browser user agent) rather than from the app itself. */
const siteRenewals = (from) => (serverLog().slice(from).match(/API Call: POST \/api\/auth\/refresh[^\n]*User-Agent: Mozilla[^\n]*/g) ?? []).length;
const refusedSockets = (from) => (serverLog().slice(from).match(/\[WsGuard\] Token verification failed[^\n]*/g) ?? []).map((l) => l.replace(/\x1b\[[0-9;]*m/g, ''));
const preloadErrors = () => (log.match(/Preload \S+ failed: .*/g) ?? []);

// 1. First open.
await start();
let feed = await attach(FEED);
await feed.run(`window.logMonitorApi.authStoreTokens(${JSON.stringify({ accessToken: access_token, refreshToken: refresh_token, user: { ...user, userId: user.id } })})`);
await sleep(1500);
await feed.run(`window.voidlogTelemetry.open(null)`);
let main = await attach(MAIN);
await main.run(`window.voidlogMainView.open('profile')`);
let site = await attach(SITE, { net: true });
await pages('first open', main, site);
await noRefreshHeld('first open', feed, site);
check('first open: the website view preload loaded', !preloadErrors().length, preloadErrors().join(' | '));

// 2. What an earlier version left behind: the player's own refresh token as a cookie of the website view.
// Like the old app wrote it: a 7-day cookie, so it outlives a restart unless the app removes it.
const set = await site.send('Network.setCookie', { name: 'refresh_token', value: oldCookie, domain: 'localhost', path: '/', httpOnly: false, expires: Date.now() / 1000 + 7 * 24 * 3600 });
const seeded = ((await site.send('Network.getAllCookies'))?.cookies ?? []).some((c) => c.name === 'refresh_token' && !c.session);
check('the old refresh_token cookie is put back for the next run, as a lasting cookie', set?.success === true && seeded);
// The same in every other web session of the app (older window code wrote it there too).
await inMain(`async (of, names, value) => { for (const n of names) for (const url of ['http://localhost:3001']) await of(n).cookies.set({ url, name: 'refresh_token', value, expirationDate: Date.now() / 1000 + 7 * 24 * 3600 }); for (const n of names) await of(n).cookies.flushStore(); }`, oldCookie);
const planted = await refreshCookiesBySession();
check('the old refresh_token cookie is put in every web session too', SESSIONS.every((n) => planted[n] >= 1), JSON.stringify(planted));
await quit();

// 3. Restart: the cookie goes before the website asks for anything, and the pages are signed in.
const logFrom = serverLog().length;
await start();
await until('signed in again', async () => (await (await attach(FEED)).run(`window.logMonitorApi.authGetStatus()`)).isAuthenticated);
check('after a restart the app is signed in', true);
await until('the app removes the old cookie', () => /Removed 1 old sign-in cookie/.test(log), 30_000).catch(() => null);
check('after restart: the app removed the old refresh_token cookie', /Removed \d+ old sign-in cookie/.test(log));
const left = await refreshCookiesBySession();
check('after restart: no refresh_token cookie in any web session of the app', SESSIONS.every((n) => left[n] === 0), JSON.stringify(left));
for (const n of SESSIONS.filter((n) => n !== 'persist:attached-webcontent')) check(`after restart: the app says it removed the cookie from ${n}`, log.includes(`old sign-in cookie(s) from ${n}`));
feed = await attach(FEED);
await feed.run(`window.voidlogTelemetry.open(null)`);
main = await attach(MAIN);
await main.run(`window.voidlogMainView.open('profile')`);
site = await attach(SITE, { net: true });
await pages('after restart', main, site);
await noRefreshHeld('after restart', feed, site);
check('after restart: the website view preload loaded', !preloadErrors().length, preloadErrors().join(' | '));

// 4. More than two token lives, then the pages once more.
await inUse('in use', site);
await pages('after two token lives', main, site);
await noRefreshHeld('after two token lives', feed, site);
const later = await refreshCookiesBySession();
check('after two token lives: still no refresh_token cookie in any web session', SESSIONS.every((n) => later[n] === 0), JSON.stringify(later));
if (process.env.SERVER_LOG) {
  check(`the website's live connection is signed in`, liveSince(logFrom) > 0);
  check('the server got no renewal from the website view since the restart (its log)', siteRenewals(logFrom) === 0, siteRenewals(logFrom));
  const refused = refusedSockets(logFrom);
  console.log(`  note: live connections the server refused since the restart: ${refused.length}${refused.length ? ` (${[...new Set(refused)].join(' | ')})` : ''}`);
}

// 5. The server ends every login of this player: now it is really over, and the app says so.
if (process.env.END_LOGINS) {
  await new Promise((r) => spawn('bash', ['-c', process.env.END_LOGINS], { stdio: 'inherit' }).once('exit', r));
  await until('the app notices', async () => (await feed.run(`window.logMonitorApi.authGetStatus()`)).loginLost, LIFE_S * 3000);
  if (process.env.SHOT) fs.writeFileSync(process.env.SHOT, Buffer.from((await feed.send('Page.captureScreenshot')).data, 'base64'));
  check('a login the server has ended is said out loud', /You're signed out/.test(await feed.run(`document.body.innerText`)));
}

// 6. Signed out, the Map page does show its sign-in prompt: the prompt check above can see one.
if (!process.env.END_LOGINS) await Promise.race([feed.run(`window.logMonitorApi.authLogout()`).catch(() => null), sleep(8000)]);
await sleep(1500);
main = await attach(MAIN);
await main.run(`window.voidlogMainView.open('map')`);
site = await attach(SITE);
await sleep(1000);
await until('map loaded signed out', () => site.run(`location.pathname.startsWith('/map') && document.readyState === 'complete'`), 60_000).catch(() => null);
await until('People tab', () => site.run(PEOPLE_TAB), 20_000).catch(() => false);
await sleep(1000);
const shown = await until('the prompt', () => site.run(`/\\bLog ?in\\b|\\bSign ?in\\b/i.test(document.body.innerText)`), 20_000).catch(() => false);
const after = await site.run(`({ path: location.pathname, user: (${STORE})?.user?.username ?? null, token: !!(${STORE})?.accessToken, text: document.body.innerText.replace(/\\s+/g, ' ').slice(0, 300) })`).catch((e) => String(e));
const appNow = await feed.run(`window.logMonitorApi.authGetStatus()`).catch((e) => String(e));
check('signed out: the Map page shows its sign-in prompt (so the prompt check works)', shown === true, JSON.stringify({ after, app: appNow }));
await quit();
if (process.env.KEEP_LOG) console.log(`app log: ${keepLog()}`);
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
