/**
 * Drives the built app and checks that its website view stays on the website and that the sign-in goes
 * nowhere else. Linux, throwaway profile, made-up sign-in, local stand-ins for the website (port 3001) and
 * for a foreign site; links "opened in the browser" are caught by a stub:
 *   xvfb-run -a node scripts/site-scope-check.mjs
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
const TOKEN = 'made-up-access-token';

const foreignHits = [];
const foreign = http.createServer((q, r) => (foreignHits.push({ url: q.url, auth: q.headers.authorization ?? '', cookie: q.headers.cookie ?? '' }), r.writeHead(200, { 'content-type': 'text/html', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }).end('<h1>foreign</h1>'))).listen(0, '127.0.0.1');
await new Promise((r) => foreign.once('listening', r));
const FOREIGN = `http://127.0.0.1:${foreign.address().port}`;
const siteHits = [];
const site = http.createServer((q, r) => {
  siteHits.push({ url: q.url, auth: q.headers.authorization ?? '' });
  if (q.url.startsWith('/leave')) return r.writeHead(302, { location: `${FOREIGN}/redirected` }).end();
  r.writeHead(200, { 'content-type': 'text/html' }).end(`<h1>site ${q.url}</h1><a id="out" href="${FOREIGN}/clicked">out</a><a id="leave" href="/leave">leave</a><a id="in" href="/ships">in</a><a id="blank" target="_blank" href="${FOREIGN}/blank">blank</a><a id="odd" href="ms-settings:about">odd</a>`);
});
await new Promise((r, no) => site.once('error', no).listen(3001, '127.0.0.1', r));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-scope-'));
const opened = path.join(dir, 'opened.txt');
fs.writeFileSync(opened, '');
fs.mkdirSync(path.join(dir, 'bin'));
for (const n of ['xdg-open', 'gio', 'gvfs-open', 'wslview', 'sensible-browser']) fs.writeFileSync(path.join(dir, 'bin', n), `#!/bin/sh\necho "$@" >> '${opened}'\n`, { mode: 0o755 });
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
const app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, NODE_ENV: 'development', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const finish = async () => {
  app.kill();
  await sleep(700);
  app.kill('SIGKILL');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
};
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), failed++, finish()));
const until = async (what, fn, ms = 45_000) => {
  for (const end = Date.now() + ms; ; await sleep(120)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => /^(page|webview)$/.test(t.type) && !t.url.startsWith('devtools'));
let viewCall;
const attach = async (re) => {
  const t = await until(String(re), async () => (await pages()).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const wait = new Map();
  ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d); });
  viewCall = (method, params) => new Promise((ok) => (wait.set(++id, ok), ws.send(JSON.stringify({ id, method, params }))));
  return (expression) => new Promise((ok, no) => (wait.set(++id, (d) => (d.result?.exceptionDetails ? no(new Error(d.result.exceptionDetails.exception?.description)) : ok(d.result?.result?.value))), ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }))));
};
const browser = () => fs.readFileSync(opened, 'utf8');

const feed = await attach(/dist\/index\.html/);
const stored = await until('sign-in', () => feed(`window.logMonitorApi.authStoreTokens({ accessToken: '${TOKEN}', refreshToken: 'made-up-refresh', user: { userId: 'u1', username: 'TestPilot', roles: ['user'] } })`));
check('our own page can store the sign-in', stored.success === true, JSON.stringify(stored));
await feed(`window.logMonitorApi.openEnhancedWebContentWindow('events')`);
let view = await attach(/localhost:3001/);
await until('website', () => view(`document.readyState === 'complete' && !!document.querySelector('#out')`));
check('the website has the sign-in', (await view(`window.electronAPI.getAuthData().then(a => a.accessToken)`)) === TOKEN);
check('and its requests carry it', siteHits.some((h) => h.auth.includes(TOKEN)));

await view(`document.querySelector('#in').click()`);
await until('link inside', async () => (await view(`location.pathname`)) === '/ships');
check('links inside the website work', true);
await view(`document.querySelector('#out').click()`);
await until('browser', () => browser().includes('/clicked'), 8000);
check('a link elsewhere opens in the browser', true);
await sleep(400);
check('and the view stays', (await view(`location.host`)) === 'localhost:3001');
await view(`document.querySelector('#leave').click()`);
await until('browser', () => browser().includes('/redirected'), 8000);
check('a redirect elsewhere goes to the browser too', (await view(`location.host`)) === 'localhost:3001');
await view(`void window.open('${FOREIGN}/popup')`);
await until('browser', () => browser().includes('/popup'), 8000);
check('so does a new window', !(await pages()).some((p) => p.url.startsWith(FOREIGN)));
await view(`document.querySelector('#blank').click()`);
await until('browser', () => browser().includes('/blank'), 8000);
check('and a target=_blank link', !(await pages()).some((p) => p.url.startsWith(FOREIGN)));
await view(`document.querySelector('#odd').click()`);
// the site's checkout: a pop-up first, then the same address in the page
await view(`void (window.open('${FOREIGN}/checkout', 'c', 'width=690') || (location.href = '${FOREIGN}/checkout'))`);
await until('browser', () => browser().includes('/checkout'), 8000);
await sleep(600);
check('the checkout opens in the browser, once', browser().split('/checkout').length === 2 && (await view(`location.host`)) === 'localhost:3001', browser());
check('camera, location and notifications are refused', (await view(`Promise.all([navigator.mediaDevices.getUserMedia({ video: true }).then(() => 'got', () => 'no'), new Promise(r => navigator.geolocation.getCurrentPosition(() => r('got'), () => r('no'))), Notification.requestPermission().then(p => p === 'granted' ? 'got' : 'no')]).then(a => a.join())`)) === 'no,no,no');
check('none of that reached the foreign site from the app', foreignHits.length === 0, JSON.stringify(foreignHits));

await view(`fetch('${FOREIGN}/api/data').then(() => 1)`);
await view(`new Promise(r => { const x = new XMLHttpRequest(); x.onloadend = r; x.open('GET', '${FOREIGN}/api/xhr?voidlog.gg'); x.send(); }).then(() => 1)`);
await view(`new Promise(r => { const f = document.createElement('iframe'); f.onload = r; f.src = '${FOREIGN}/frame'; document.body.append(f); }).then(() => 1)`);
check('requests and frames elsewhere carry no sign-in', foreignHits.length >= 3 && foreignHits.every((h) => !h.auth && !/access_token|refresh_token/.test(h.cookie)), JSON.stringify(foreignHits));
check('nothing but web links is handed over', !/file:|javascript:|ms-settings/.test(browser()), browser());

// Second line of defence: force a foreign page into the view, past the navigation rules.
const before = foreignHits.length;
await until('foreign page', async () => { await viewCall('Page.navigate', { url: `${FOREIGN}/forced` }); return (await view(`location.pathname`)) === '/forced'; }, 8000);
await sleep(300);
check('forced page: reading the sign-in gives nothing', (await view(`window.electronAPI.getAuthData().then(a => JSON.stringify(a), () => 'refused')`)).includes(TOKEN) === false);
await view(`window.electronAPI.updateTokens({ accessToken: 'planted', refreshToken: 'planted', user: { userId: 'x', username: 'x' } }).catch(() => 0)`);
await view(`window.electronAPI.refreshTokens().catch(() => 0)`);
check('forced page: the sign-in cannot be replaced', (await feed(`window.logMonitorApi.authGetTokens().then(t => t.accessToken)`)) === TOKEN);
check('forced page: requests carry no sign-in', foreignHits.slice(before).every((h) => !h.auth && !/_token/.test(h.cookie)));
check('forced page: nothing is pushed to it', await view(`new Promise(r => { window.electronAPI.onAuthUpdate(() => r(false)); setTimeout(() => r(true), 1500); })`));
check('the log holds no sign-in', !log.includes(TOKEN) && !log.includes('made-up-refresh'));
await finish();
