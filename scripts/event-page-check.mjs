/**
 * A click on a feed event in the built app, against a stand-in server (ws://localhost:5324) and a stand-in website:
 * an event the server has opens /event/<id> in the website window; one without, or with the server gone, the details
 * window as before.
 *   npm run build
 *   SOCKET_IO=<dir of the socket.io server package> xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/event-page-check.mjs [shots dir]
 * REAL_EVENT=<id of a public event> adds a picture of its page on voidlog.gg.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const require = createRequire(import.meta.url);
const { Server } = require(process.env.SOCKET_IO || 'socket.io');
const root = path.resolve(import.meta.dirname, '..');
const shots = process.argv[2] ? path.resolve(process.argv[2]) : null;
if (shots) fs.mkdirSync(shots, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};

// the stand-in server: lets the app in and sends it events
let io;
const startServer = () => {
  const web = http.createServer((q, r) => ((r.statusCode = 404), r.end()));
  io = new Server(web);
  io.of('/client').on('connection', (s) => s.emit('authenticated'));
  web.listen(5324);
};
const asked = [];
const site = http.createServer((q, r) => {
  asked.push(q.url);
  r.setHeader('content-type', 'text/html');
  r.end(`<body style="margin:0;padding:40px;background:#0b0b0e;color:#fff;font:20px sans-serif">stand-in page ${q.url.split('?')[0]}</body>`);
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
const standIn = `http://127.0.0.1:${site.address().port}`;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-eventpage-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
fs.mkdirSync(path.join(dir, 'bin'));
fs.writeFileSync(path.join(dir, 'bin', 'xdg-open'), '#!/bin/sh\n', { mode: 0o755 });

let app, log, port;
const start = async (webUrl) => {
  log = '';
  app = spawn(require('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, BROWSER: `${dir}/bin/xdg-open`, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: webUrl }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
};
const end = async () => {
  const gone = new Promise((r) => app.once('exit', r));
  process.kill(app.pid, 'SIGTERM');
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  await sleep(500);
};
process.on('uncaughtException', (e) => (console.error(e, log?.slice(-2500)), (() => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} })(), process.exit(1)));
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
async function cdp(target, calls) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const send = (method, params = {}) => new Promise((r) => {
    const my = ++id;
    const h = (m) => { const d = JSON.parse(m); if (d.id === my) { ws.off('message', h); r(d.result); } };
    ws.on('message', h);
    ws.send(JSON.stringify({ id: my, method, params }));
  });
  try { return await calls(send); } finally { ws.close(); }
}
const find = (re) => until(String(re), async () => (await pages()).find((p) => re.test(p.url)));
const on = async (re, expression) => cdp(await find(re), async (send) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value);
const shot = async (re, name) => shots && cdp(await find(re), async (send) => fs.writeFileSync(path.join(shots, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')));
const FEED = /dist\/index\.html/, BAR = /wiki-window\.html/, DETAILS = /event-details\.html/, EVENT = /\/event\//;
const open = async (re) => (await pages()).some((p) => re.test(p.url));
const closeDetails = async () => { await on(DETAILS, 'window.close()').catch(() => {}); await until('details closed', async () => !(await open(DETAILS))); };
const rows = () => on(FEED, `document.querySelectorAll('.kill-event-item').length`);
const click = (victim) => on(FEED, `(() => { const row = [...document.querySelectorAll('.kill-event-item')].find((e) => e.textContent.includes('${victim}')); row?.click(); return !!row; })()`);
const send = (id, victim, secondsAgo) => io.of('/client').emit('processed_event', { id, correlationId: `made_up_${victim}`, type: 'player_kill', timestamp: new Date(Date.now() - secondsAgo * 1000).toISOString(), data: { victims: [victim], killers: ['Test_Cy'], weapon: 'behr_rifle_ballistic_01', location: 'Orison', gameMode: 'PU' } });
const ID = '11111111-2222-4333-8444-555555555555';

startServer();
await start(standIn);
await find(FEED);
await until('connected', async () => io.of('/client').sockets.size > 0);
await sleep(2500);
send(ID, 'Test_Ava', 60);
send('no-server-page', 'Test_Bo', 30);
await until('two rows', async () => (await rows()) >= 2, 15000);
await sleep(1000);
await shot(FEED, 'event-feed.png');

check('click on an event the server has', await click('Test_Ava'));
await find(BAR);
const page = await find(EVENT);
await sleep(3000);
check('opens its page in the website window', page.url.startsWith(`${standIn}/event/${ID}`) && !(await open(DETAILS)), page.url);
await shot(EVENT, 'event-page-window.png');

check('click on one without a page', await click('Test_Bo'));
await find(DETAILS);
await sleep(1500);
check('keeps the details window', (await pages()).filter((p) => EVENT.test(p.url)).length === 1);
await shot(DETAILS, 'event-fallback.png');
await closeDetails();

io.close();
await sleep(3000);
const before = asked.length;
check('click with the server gone', await click('Test_Ava'));
await find(DETAILS);
await sleep(1500);
check('keeps the details window, no page is asked for', !asked.slice(before).some((u) => u.startsWith('/event/')), asked.slice(before).join(' '));
await closeDetails();
await end();

// after a restart the row still knows its page
startServer();
await start(standIn);
await find(FEED);
await until('connected', async () => io.of('/client').sockets.size > 0);
await until('rows from the history', async () => (await rows()) >= 2);
await sleep(2000);
await click('Test_Ava');
const again = await find(EVENT).catch(() => null);
check('after a restart it still opens its page', !!again?.url.startsWith(`${standIn}/event/${ID}`), again?.url);
await end();

if (process.env.REAL_EVENT) {
  await start('https://voidlog.gg');
  await find(FEED);
  await until('connected', async () => io.of('/client').sockets.size > 0);
  await sleep(2000);
  await on(FEED, `window.logMonitorApi.openServerEvent('${process.env.REAL_EVENT}')`);
  await find(EVENT);
  await sleep(8000);
  await shot(EVENT, 'event-page-real.png');
  await end();
}
io.close();
site.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
