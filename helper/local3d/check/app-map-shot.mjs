/**
 * The built app in development mode showing the website's 3D map with a station from a local folder
 * (VOIDLOG_STATION_DIR). The website must already be served on this PC (WEB, default http://localhost:3461) with its
 * API pointed at nothing; names other than localhost do not resolve, so nothing leaves the PC. Drawn on the CPU.
 *   xvfb-run -a -s "-screen 0 1920x1200x24" node helper/local3d/check/app-map-shot.mjs <out.png> <stationDir> [zoom]
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const [out, stations, zoom = '0'] = process.argv.slice(2);
const web = process.env.WEB ?? 'http://localhost:3461';
const root = path.resolve(import.meta.dirname, '../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-map-'));
fs.writeFileSync(path.join(work, 'config.json'), JSON.stringify({ guestModePreference: true, telemetryEnabled: false }));

const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, ['.', '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost', `--user-data-dir=${work}`, '--remote-debugging-port=0'], {
  cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: web, VOIDLOG_STATION_DIR: stations ? path.resolve(stations) : '' },
});
let log = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const until = async (what, fn, ms = 60_000) => { for (const end = Date.now() + ms; ; await sleep(300)) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); } };
let port;
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
/** A window's debugger, kept open: what is added to it stays for as long. */
async function open(match) {
  const target = await until(`window ${match}`, async () => (await pages()).find((p) => p.url.includes(match)));
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 27 });
  await new Promise((r, no) => (ws.on('open', r), ws.on('error', no)));
  const waiting = new Map();
  const events = [];
  ws.on('message', (m) => { const d = JSON.parse(m); if (d.id) waiting.get(d.id)?.(d.result); else events.push(d); });
  let id = 0;
  const send = (method, params = {}) => Promise.race([new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); }), sleep(120_000)]);
  const run = async (expression) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
  return { send, run, events };
}

try {
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  await sleep(5000);
  const feed = await open('dist/index.html');
  await until('Telemetry button', () => feed.run(`!!document.querySelector('.tb')`));
  await feed.run(`document.querySelector('.tb').click()`);
  const main = await open('web-content.html');
  await until('the menu', () => main.run(`[...document.querySelectorAll('button, a')].some((b) => /^\\s*map\\s*$/i.test(b.textContent))`));
  await main.run(`[...document.querySelectorAll('button, a')].find((b) => /^\\s*map\\s*$/i.test(b.textContent)).click()`);
  const site = await open(`${web}/map`);
  await site.send('Page.enable');
  await site.send('Runtime.enable');
  await site.send('Network.enable');
  // drawn on the CPU here: tell the page it has a graphics card, or the map stays flat
  await site.send('Page.addScriptToEvaluateOnNewDocument', { source: `for (const P of [WebGL2RenderingContext.prototype, WebGLRenderingContext.prototype]) { const get = P.getParameter; P.getParameter = function (p) { return p === 0x9246 ? 'ANGLE (Test graphics card)' : get.call(this, p); }; } localStorage.setItem('voidlog:map:settings', JSON.stringify({ view: '3d', motion: 'reduced' }));` });
  await site.send('Page.navigate', { url: `${web}/map?in=port-tressler&source=electron&embedded=true` });
  await until('the 3D map', () => site.run(`!!document.querySelector('.stage canvas.solid')`), 120_000);
  await until('the station files', () => site.events.filter((e) => e.method === 'Network.loadingFinished').length && site.events.some((e) => /map-bodies\/f\/port-tressler\.near\./.test(e.params?.response?.url ?? '')), 120_000).catch((e) => console.log(e.message));
  for (let i = 0; i < Number(zoom); i++) {
    const at = JSON.parse(await site.run(`JSON.stringify((() => { const b = document.querySelector('.stage').getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })())`));
    await site.send('Input.dispatchMouseEvent', { type: 'mouseWheel', ...at, deltaX: 0, deltaY: -240 });
    await sleep(600);
  }
  await sleep(15_000);
  const shot = await site.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(out, Buffer.from(shot.data, 'base64'));
  console.log('files', site.events.map((e) => e.params?.response?.url ?? '').filter((u) => u.includes('map-bodies')).map((u) => u.split('/').pop()).join(' '));
  console.log(await site.run(`document.querySelector('.crumbs')?.textContent.replace(/\\s+/g, ' ').trim()`));
} finally {
  fs.writeFileSync(`${out}.log`, log);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  await sleep(500);
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(0);
