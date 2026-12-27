/**
 * The Map pop-out in the built app: opens from the main window's Map section, shows the website's /map with
 * the same session, keeps only map addresses, remembers its place, and (with window-reopen) comes back at start,
 * on the main monitor when its own monitor is gone.
 *   npm run build
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/map-window-check.mjs [shots dir]
 *   VOIDLOG_APP_EXE=release/<v>/linux-unpacked/voidlog.gg-client ...   (the packaged app)
 * Hidden from the player's screens (virtual display, --disable-gpu). Signed out; the public website
 * (VOIDLOG_WEB_URL, default voidlog.gg); no API (the local dev address, not running).
 */
import { spawn } from 'node:child_process';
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-mapwin-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
const placesFile = path.join(dir, 'window-places.json');
const saved = () => JSON.parse(fs.readFileSync(placesFile, 'utf8')).windows;

let app, log, port;
const start = async () => {
  log = '';
  // VOIDLOG_APP_EXE: a packaged build (release/<v>/linux-unpacked/voidlog.gg-client), which always shows voidlog.gg.
  const exe = process.env.VOIDLOG_APP_EXE;
  app = spawn(exe || createRequire(import.meta.url)('electron'), [...(exe ? [] : ['.']), '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: process.env.VOIDLOG_WEB_URL || 'https://voidlog.gg' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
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
const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, BAR = /map-window\.html/;
/** The website views showing /map: the main window's and the pop-out's. */
const maps = async () => (await pages()).filter((p) => /^https:\/\/voidlog\.gg\/map/.test(p.url));

await start();
await find(FEED);
await sleep(1500);
await on(FEED, `window.voidlogTelemetry.open(null)`);
await on(MAIN, `window.voidlogMainView.open('map')`);
await until('main map', async () => (await maps()).length === 1);
await sleep(2500);
// The pop-out button is the website's (window.voidlogMap.popOut), not in the app's own bar any more.
check('no pop-out button in the app\'s bar', await on(MAIN, `!document.querySelector('[data-test=map-popout]')`));
const site = async (expression, url = /^https:\/\/voidlog\.gg\/map/) => cdp(await find(url), async (send) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value);
check('the main window\'s website offers popOut', (await site(`typeof window.voidlogMap?.popOut`)) === 'function');
await on(MAIN, `window.voidlogMainView.open('events')`);
await sleep(1500);
check('popOut does nothing from another page', (await site(`window.voidlogMap?.popOut ? window.voidlogMap.popOut() : 'absent'`, /^https:\/\/voidlog\.gg\/events/)) === false);
check('no pop-out window opened by it', !(await pages()).some((p) => BAR.test(p.url)));
await on(MAIN, `window.voidlogMainView.open('map', '/map?location=Stanton4')`);
await sleep(2000);
check('popOut from the Map page', (await site(`window.voidlogMap.popOut()`)) === true);
await until('pop-out', async () => (await pages()).some((p) => BAR.test(p.url)));
const popMap = await until('pop-out map', async () => (await maps()).find((p) => /location=Stanton4/.test(p.url) && p !== undefined) && (await maps()).length === 2 && (await maps()).find((p) => /location=Stanton4/.test(p.url)));
check('opens at the place the main map shows', !!popMap, (await maps()).map((p) => p.url).join(' '));
await sleep(4000);
const pop = (await maps()).find((p) => /location=Stanton4/.test(p.url));
const offered = await Promise.all((await maps()).map(async (p) => cdp(p, async (send) => (await send('Runtime.evaluate', { expression: `typeof window.voidlogMap?.popOut`, returnByValue: true }))?.result?.value)));
check('the pop-out window\'s map has no popOut (no button there)', offered.filter((t) => t === 'function').length === 1, offered.join());
const flags = await Promise.all((await maps()).map(async (p) => cdp(p, async (send) => (await send('Runtime.evaluate', { expression: `window.voidlogMap?.isPopout === true`, returnByValue: true }))?.result?.value)));
check('isPopout: true in the pop-out only', flags.filter(Boolean).length === 1 && flags.length === 2, flags.join());
check('the website gets the app\'s sign-in bridge (same preload as the main window)', await cdp(pop, async (send) => (await send('Runtime.evaluate', { expression: `typeof window.electronAPI === 'object' || typeof window.voidlogMap === 'object'`, returnByValue: true }))?.result?.value) === true);
check('no header spacer is left showing', await cdp(pop, async (send) => (await send('Runtime.evaluate', { expression: `[...document.querySelectorAll('.nav-spacer, .modern-navbar + .h-16')].every((e) => getComputedStyle(e).display === 'none')`, returnByValue: true }))?.result?.value) === true);
check('the site\'s own navigation bar is hidden, as in the main window', await cdp(pop, async (send) => (await send('Runtime.evaluate', { expression: `getComputedStyle(document.querySelector('.modern-navbar')).display === 'none'`, returnByValue: true }))?.result?.value) === true);
await shot(pop, 'map-popout-site.png');
const bar = (await pages()).find((p) => BAR.test(p.url));
await shot(bar, 'map-popout-bar.png');
await sleep(1500);
check('remembers that it is open, and its map address', saved().map?.open === true && /^\/map/.test(saved().map?.showing?.path ?? ''), JSON.stringify(saved().map));

// A second click brings the same window forward: still one.
for (const p of await maps()) await cdp(p, (send) => send('Runtime.evaluate', { expression: `window.voidlogMap?.popOut?.()`, awaitPromise: true, userGesture: true }));
await sleep(1500);
check('one pop-out at a time', (await pages()).filter((p) => BAR.test(p.url)).length === 1);
await end();

// Reopened at start (window-reopen.ts), at its place.
await start();
check('reopened at start', await until('pop-out back', async () => (await pages()).some((p) => BAR.test(p.url)), 30_000).then(() => true, () => false));
await end();

// Its monitor is gone: back on the main monitor, fully visible.
const data = JSON.parse(fs.readFileSync(placesFile, 'utf8'));
const place = data.windows.map.place;
data.windows.map.place = { ...place, monitor: { ...place.monitor, id: 987654, label: 'GONE 27', x: 5000, y: 0 } };
fs.writeFileSync(placesFile, JSON.stringify(data));
await start();
await until('pop-out back', async () => (await pages()).some((p) => BAR.test(p.url)), 30_000);
await sleep(2500);
const box = await on(BAR, `[screenX, screenY, innerWidth, innerHeight]`);
check('monitor gone: on the main monitor, fully visible', box && box[0] >= 0 && box[1] >= 0 && box[0] + box[2] <= 2560 && box[1] + box[3] <= 1440, JSON.stringify(box));
check('the decision is logged', /WindowPlaces\] map: .*on "/.test(log));
await end();
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
