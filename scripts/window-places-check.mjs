/**
 * Starts the built app, places windows, ends it in different ways and checks what the next start brings back:
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/window-places-check.mjs
 * One virtual monitor only: several monitors are covered by test:window-places with made-up sets.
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
const site = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end(`<div id="__nuxt">${q.url}</div>`)).listen(0, '127.0.0.1');
await new Promise((r) => site.once('listening', r));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-places-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
const saved = () => JSON.parse(fs.readFileSync(path.join(dir, 'window-places.json'), 'utf8')).windows;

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
  app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}` }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
};
const end = async (how) => {
  const gone = new Promise((r) => app.once('exit', r));
  if (how === 'crash') process.kill(-app.pid, 'SIGKILL');
  else process.kill(app.pid, 'SIGTERM'); // Electron quits normally on SIGTERM
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  await sleep(500);
};
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1200)), (() => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} })(), process.exit(1)));
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
const isOpen = async (re) => (await pages()).some((p) => re.test(p.url));
const on = async (re, expression) => {
  const t = await until(String(re), async () => (await pages()).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  const v = await new Promise((r) => (ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result?.result?.value); }), ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }))));
  ws.close();
  return v;
};
const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, POP = /telemetry\.html/, SET = /settings\.html/;
const box = (re) => on(re, `[screenX, screenY, innerWidth, innerHeight].join()`);

await start();
await until('feed', () => isOpen(FEED));
await sleep(1500);
check('first start: only the feed', !(await isOpen(MAIN)) && !(await isOpen(POP)) && !(await isOpen(SET)));
await on(FEED, `window.voidlogTelemetry.open(null)`);
await on(MAIN, `window.voidlogTelemetry.popout()`);
await on(FEED, `void window.logMonitorApi.openSettingsWindow()`);
await until('settings', () => isOpen(SET));
await on(MAIN, `window.voidlogMainView.open('map', '/map?location=Stanton4')`);
await sleep(500);
await on(MAIN, `window.resizeTo(1210, 777), window.moveTo(333, 144)`);
await on(POP, `window.resizeTo(820, 610), window.moveTo(1500, 620)`);
await on(POP, `window.voidlogTelemetry.setOnTop(true)`);
await sleep(1500);
const [mainBox, popBox] = [await box(MAIN), await box(POP)];
check('places are saved as they change', saved().main?.place?.width === 1210 && saved().telemetry?.place?.onTop === true, JSON.stringify(saved()));

await end('crash');
await start();
await until('all back', async () => (await isOpen(MAIN)) && (await isOpen(POP)) && (await isOpen(SET)));
await sleep(2500);
check('after a crash every window is back', true);
check('main window: same place and size', (await box(MAIN)) === mainBox, `${mainBox} -> ${await box(MAIN)}`);
check('pop-out: same place and size', (await box(POP)) === popBox, `${popBox} -> ${await box(POP)}`);
check('pop-out still on top', (await on(POP, `window.voidlogTelemetry.popoutState().then(s => s.onTop)`)) === true);
check('main window shows what it showed', await until('map', () => isOpen(/\/map\?location=Stanton4/), 8000).then(() => true, () => false), JSON.stringify(saved().main.showing));
check('decisions are logged', /WindowPlaces\] main: 1210x777 at 333,144 on/.test(log));

// Moved, then closed or quit at once: nothing to wait for.
await on(POP, `window.moveTo(1400, 500)`);
await sleep(60);
const popMoved = await box(POP);
await on(SET, `void window.logMonitorApi.closeSettingsWindow()`);
await sleep(60);
await end('quit');
await start();
await until('back', async () => (await isOpen(MAIN)) && (await isOpen(POP)));
await sleep(1500);
check('after a normal quit the open windows are back', true);
check('a move just before quitting is kept', (await box(POP)) === popMoved && popMoved !== popBox, `${popMoved} -> ${await box(POP)}`);
check('the one closed just before quitting stays closed', !(await isOpen(SET)));

await on(FEED, `window.logMonitorApi.invoke('window-places:reset')`);
await sleep(1200);
check('reset moves the windows', (await box(MAIN)) !== mainBox);
await on(FEED, `window.logMonitorApi.invoke('window-places:set', false)`);
await end('quit');
await start();
await until('feed', () => isOpen(FEED));
await sleep(3000);
check('switched off: only the feed opens', !(await isOpen(MAIN)) && !(await isOpen(POP)));
await end('quit');

// An event that is gone: tried once, not at every start.
const file = path.join(dir, 'window-places.json');
const data = JSON.parse(fs.readFileSync(file, 'utf8'));
fs.writeFileSync(file, JSON.stringify({ ...data, restore: true, windows: { eventDetails: { open: true, showing: { eventId: 'gone' } } } }));
await start();
await until('given up', () => /eventDetails: that event is no longer stored/.test(log), 40_000);
check('a missing event is not tried again', saved().eventDetails.open === false);
await end('quit');

for (const [name, text] of [['cut off', '{"version":1,"windows":{"main":{"op'], ['empty', ''], ['wrong types', '{"version":"x","restore":7,"windows":{"main":3,"feed":{"place":{"x":"a"}}}}']]) {
  fs.writeFileSync(file, text);
  await start();
  check(`a damaged file (${name}) does not stop the app`, await until('feed', () => isOpen(FEED), 20_000).then(() => true, () => false));
  await sleep(1000);
  await end('quit');
}
fs.rmSync(dir, { recursive: true, force: true });
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
