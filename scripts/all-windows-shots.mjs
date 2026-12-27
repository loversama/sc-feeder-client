/**
 * Screenshots of every app window in the built app, for comparing their title bars and window buttons:
 * feed, main window, Telemetry pop-out, Map pop-out, Settings (Sharing and Telemetry & Overlay), event details.
 *   npm run build
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/all-windows-shots.mjs <out dir>
 * Hidden from the player's screens (virtual display, --disable-gpu), signed out, a made-up Game.log from the
 * test fixtures, the public website (VOIDLOG_WEB_URL, default voidlog.gg), no API (local dev address, not running).
 * Writes <name>.png (the window's own page) and bars.png (the top 64 px of every window, one under the other).
 * Window buttons drawn by the system (not by the page) are not in a page capture: the script says which.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'window-shots'));
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-windows-'));
const logDir = path.join(dir, 'LIVE');
fs.mkdirSync(logDir);
fs.copyFileSync(path.join(root, 'test/feed/fixtures/session-5.0.205.txt'), path.join(logDir, 'Game.log'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: path.join(logDir, 'Game.log'), gameRoot: '', gameRootMigrated: true }));
fs.writeFileSync(path.join(dir, 'window-places.json'), JSON.stringify({ version: 1, restore: false, windows: {} }));

let log = '';
const app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: process.env.VOIDLOG_WEB_URL || 'https://voidlog.gg' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const stop = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} };
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), stop(), process.exit(1)));
const port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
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
const shot = async (re, name) => {
  const t = await find(re);
  await cdp(t, async (send) => fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')));
  // Window buttons in the page (custom-electron-titlebar) or drawn by the system?
  const own = await on(re, `!!document.querySelector('.cet-window-controls')`);
  const size = await on(re, `[innerWidth, innerHeight].join('x')`);
  console.log(`${name}.png ${size} window buttons: ${own ? 'in the page' : 'system (not in the capture)'}`);
};

const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, TELE = /telemetry\.html/, SET = /settings\.html/, DETAILS = /event-details\.html/;
await find(FEED);
await sleep(6000);
await shot(FEED, 'feed');

await on(FEED, `window.voidlogTelemetry.open(null)`);
await find(MAIN);
await on(MAIN, `window.resizeTo(1280, 800)`);
await sleep(3000);
await shot(MAIN, 'main');

await on(MAIN, `window.voidlogTelemetry.popout()`);
await sleep(4000);
await shot(TELE, 'telemetry-popout');

await on(MAIN, `window.voidlogMainView.open('map')`);
await sleep(6000);
await on(MAIN, `document.querySelector('[data-test=map-popout]')?.click()`);
await sleep(6000);
const mapBar = (await pages()).find((p) => /map-window\.html|^data:text\/html/.test(p.url));
if (mapBar) await shot(new RegExp(mapBar.url.startsWith('data:') ? '^data:text\\/html' : 'map-window\\.html'), 'map-popout');
else console.log('map-popout: not found');

await on(FEED, `void window.logMonitorApi.openSettingsWindow()`);
await find(SET);
await sleep(3000);
for (const [cat, name] of [['sharing', 'settings-sharing'], ['telemetry', 'settings-overlay']]) {
  await on(SET, `document.querySelector('[data-test=cat-${cat}]').click()`);
  await sleep(1500);
  if (cat === 'telemetry') await on(SET, `document.querySelector('[data-anchor=party-overlay]')?.scrollIntoView()`);
  await sleep(500);
  await shot(SET, name);
}

// Event details: a made-up event (the window shows what it is given).
await on(FEED, `window.logMonitorApi.openEventDetailsWindow({ id: 'shot-1', timestamp: new Date().toISOString(), killers: ['TestPilot'], victims: ['Collision'], deathType: 'Collision', eventType: 'player_death', eventDescription: 'Collision death near MIC-L1', isPlayerInvolved: true, location: 'Stanton' })`);
try {
  await find(DETAILS);
  await sleep(3000);
  await shot(DETAILS, 'event-details');
} catch {
  console.log('event-details: could not be opened');
}
fs.writeFileSync(path.join(out, 'app.log'), log.split('\n').filter((l) => /error|warn/i.test(l)).slice(-150).join('\n'));
stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
