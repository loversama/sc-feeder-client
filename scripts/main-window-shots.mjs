/**
 * Screenshots of the built app's feed window and main window, side by side, for styling work.
 *   npm run build   (dist/ and dist-electron/)
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/main-window-shots.mjs <out dir> [section ...]
 * Runs the real app hidden from the player's screens (virtual display, --disable-gpu), signed out (no API: the
 * local dev address, which is not running), the public website (VOIDLOG_WEB_URL, default voidlog.gg), with a
 * made-up Game.log from the test fixtures so the feed has rows. The main window's website part is a separate
 * view: it is captured on its own and drawn under the window's bar, where the app puts it.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const out = path.resolve(process.argv[2] || path.join(root, 'main-window-shots'));
const sections = process.argv.slice(3).length ? process.argv.slice(3) : ['events', 'map'];
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-shots-'));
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

const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
async function cdp(re, calls) {
  const t = await until(String(re), async () => (await targets()).find((p) => re.test(p.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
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
const evaluate = (re, expression) => cdp(re, async (send) => (await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value);
const shot = (re, file) => cdp(re, async (send) => {
  const r = await send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
  return file;
});

const FEED = /dist\/index\.html/, MAIN = /web-content\.html/, SITE = /voidlog\.gg/;
await until('feed', async () => (await targets()).some((p) => FEED.test(p.url)));
await sleep(6000); // the log is read and the rows drawn
await shot(FEED, path.join(out, 'feed.png'));
console.log('feed.png', await evaluate(FEED, `[innerWidth, innerHeight].join('x')`));

await evaluate(FEED, `window.voidlogTelemetry ? window.voidlogTelemetry.open(null) : null`);
await until('main window', async () => (await targets()).some((p) => MAIN.test(p.url)));
await evaluate(MAIN, `window.resizeTo(1280, 800)`);
for (const s of sections) {
  await evaluate(MAIN, `window.voidlogMainView.open(${JSON.stringify(s)})`);
  await sleep(9000);
  const top = await evaluate(MAIN, `document.querySelector('header')?.getBoundingClientRect().bottom ?? 0`);
  await shot(MAIN, path.join(out, `main-${s}-bar.png`));
  const site = (await targets()).find((p) => SITE.test(p.url));
  if (site) await shot(SITE, path.join(out, `main-${s}-site.png`));
  fs.writeFileSync(path.join(out, `main-${s}.json`), JSON.stringify({ top, site: site?.url ?? null }));
  console.log(`main-${s}`, top, site?.url ?? 'no site view');
}
await evaluate(MAIN, `window.voidlogMainView.open('telemetry')`);
await sleep(3000);
await shot(MAIN, path.join(out, 'main-telemetry-bar.png'));
fs.writeFileSync(path.join(out, 'app.log'), log.split('\n').filter((l) => /MainView|SiteGuard|WebContent|error/i.test(l)).slice(-200).join('\n'));
stop();
fs.rmSync(dir, { recursive: true, force: true });
process.exit(0);
