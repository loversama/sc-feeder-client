/**
 * The wiki window in the built app: one window for the pages of names in the feed, used again, "Open in browser",
 * its place kept and not reopened at start.
 *   npm run build
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/wiki-window-check.mjs [shots dir]
 * Signed out, the public website, no API; the last part a stand-in site that answers 503 first.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-wikiwin-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
const placesFile = path.join(dir, 'window-places.json');
const saved = () => JSON.parse(fs.readFileSync(placesFile, 'utf8')).windows;

let app, log, port, standIn;
const start = async () => {
  log = '';
  // VOIDLOG_APP_EXE: a packaged build (release/<v>/linux-unpacked/voidlog.gg-client), which always shows voidlog.gg.
  const exe = process.env.VOIDLOG_APP_EXE;
  app = spawn(exe || createRequire(import.meta.url)('electron'), [...(exe ? [] : ['.']), '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, BROWSER: `${dir}/bin/xdg-open`, DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: standIn || process.env.VOIDLOG_WEB_URL || 'https://voidlog.gg' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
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
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), (() => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} })(), process.exit(1)));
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
const shot = async (target, name) => shots && cdp(target, async (send) => fs.writeFileSync(path.join(shots, name), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')));
const FEED = /dist\/index\.html/, BAR = /wiki-window\.html/, VIEW = /^https:\/\/voidlog\.gg\/(weapon|ship|location|mission|orgs)\//;
const views = async () => (await pages()).filter((p) => VIEW.test(p.url));
// nothing may reach a real browser from here
fs.mkdirSync(path.join(dir, 'bin'));
fs.writeFileSync(path.join(dir, 'bin', 'xdg-open'), '#!/bin/sh\n', { mode: 0o755 });

await start();
await find(FEED);
await sleep(2000);
// The real website list: what has a page, and what stays text.
const links = await on(FEED, `window.logMonitorApi.eventPageLinks([{kind:'item',id:'behr_rifle_ballistic_01'},{kind:'ship',id:'AEGS_Sabre'},{kind:'place',id:'new-babbage'},{kind:'org',id:'nosuchorg_zz'},{kind:'item',id:'Made_Up_Drink'},{kind:'mission',id:'00000000-made-up'}])`);
console.log(JSON.stringify(links));
check('known names have a page', !!(links['item:behr_rifle_ballistic_01'] && links['ship:AEGS_Sabre'] && links['place:new-babbage']));
check('unknown names have none', !links['org:nosuchorg_zz'] && !links['item:Made_Up_Drink'] && !links['mission:00000000-made-up']);
check('a page outside the wiki is refused', (await on(FEED, `window.logMonitorApi.openEventPage('/settings')`)) === false && !(await pages()).some((p) => BAR.test(p.url)));
check('a link opens', (await on(FEED, `window.logMonitorApi.openEventPage(${JSON.stringify(links['item:behr_rifle_ballistic_01'])})`)) === true);
await find(BAR);
const first = await find(VIEW);
await sleep(5000);
check('the page is the one asked for', (await views()).length === 1 && first.url.includes('/weapon/'), (await views()).map((p) => p.url).join(' '));
await shot(first, 'wiki-window-page.png');
await shot(await find(BAR), 'wiki-window-bar.png');
check('the loading line is gone with the page there', (await on(BAR, `!document.querySelector('.line')`)) === true);
await on(FEED, `window.logMonitorApi.openEventPage(${JSON.stringify(links['ship:AEGS_Sabre'])})`);
await until('second page in the same view', async () => (await views()).some((p) => /\/ship\//.test(p.url)));
await sleep(3000);
check('one window, used again', (await pages()).filter((p) => BAR.test(p.url)).length === 1 && (await views()).length === 1);
await on(BAR, `document.querySelector('[data-test=wiki-browser]').click()`);
const asked = await until('browser', () => log.match(/Open in browser: (\S+)/)?.[1], 8000).catch(() => '');
check('"Open in browser" asks for the page on screen', /^\/ship\/[^?]+$/.test(asked), asked);
await on(BAR, `(window.resizeTo(900, 700), 1)`);
await sleep(1500);
check('its place is remembered', !!saved().wiki?.place, JSON.stringify(saved().wiki));
await end();

// Not reopened at start; at the next click it is where and as big as it was.
await start();
await find(FEED);
await sleep(3000);
check('not reopened by itself', !(await pages()).some((p) => BAR.test(p.url)));
await on(FEED, `window.logMonitorApi.openEventPage('/location/x')`);
await find(BAR);
await sleep(2500);
const size = await on(BAR, `[innerWidth, innerHeight]`);
check('same size again', Math.abs(size[0] - 900) < 3, JSON.stringify([size, saved().wiki?.place]));
await end();
// A page that does not load: the window says so, and Try again loads it.
let up = false;
const site = http.createServer((q, r) => {
  r.statusCode = up ? 200 : 503;
  r.setHeader('content-type', 'text/html');
  r.end('<body style="margin:0;background:#0b0b0e;color:#fff">stand-in page</body>');
});
await new Promise((r) => site.listen(0, '127.0.0.1', r));
standIn = `http://127.0.0.1:${site.address().port}`;
await start();
await find(FEED);
await sleep(2000);
await on(FEED, `window.logMonitorApi.openEventPage('/ship/TEST_Ship')`);
await find(BAR);
await sleep(4000);
check('a page that fails says so', (await on(BAR, `document.querySelector('[role=alert]')?.textContent`)) === "This page didn't load.");
await shot(await find(BAR), 'wiki-window-failed.png');
up = true;
await on(BAR, `document.querySelector('[data-test=wiki-retry]').click()`);
await sleep(4000);
check('Try again loads it', (await on(BAR, `!document.querySelector('[role=alert]')`)) === true);
await end();
site.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
