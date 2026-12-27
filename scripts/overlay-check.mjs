/**
 * Are the in-game overlays really there? The built app with both overlays on, a fake game, Linux under Xvfb:
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/overlay-check.mjs [screenshot.png]
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gamePort = 20000 + Math.floor(Math.random() * 20000);
const gameJs = path.join(root, 'test/telemetry/.out/fake-game.mjs');
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), ['test/telemetry/fake-game.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${gameJs}`, '--log-level=warning'], { cwd: root });
const game = spawn(process.execPath, [gameJs, String(gamePort), 'session'], { stdio: 'ignore' });
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-overlay-'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: true, telemetryShare: false, overlayEnabled: true, overlayAlwaysShow: true, partyOverlayEnabled: true }, null, '\t'));
const app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9', VOIDLOG_TELEMETRY_ADDRESS: `127.0.0.1:${gamePort}` }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const stop = (code) => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} game.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), stop(1)));
const until = async (fn, ms = 40_000) => { for (const end = Date.now() + ms; ; await sleep(200)) { const v = await Promise.resolve(fn()).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${fn}`); } };
const connect = async (url) => { const ws = new WebSocket(url); await new Promise((r) => ws.on('open', r)); let id = 0; const wait = new Map(); ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d.result); }); return (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))); };
const port = await until(() => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
const page = async (re) => connect((await until(async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((t) => re.test(t.url)))).webSocketDebuggerUrl);

let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);
const said = (who) => until(() => log.match(new RegExp(`\\[OverlayCheck\\] ${who}: (.*)`))?.[1], 30_000).catch(() => 'nothing in the log');
const debug = await page(/\/overlay\.html/);
const party = await page(/party-overlay\.html/);
const text = async (c) => (await c('Runtime.evaluate', { expression: 'document.body.innerText' })).result?.value ?? '';
check('debug overlay shows the game data', await until(async () => /streaming/i.test(await text(debug)) && /vehicle|actor/i.test(await text(debug))).catch(() => false), await text(debug));
check('debug overlay: the app says it is drawn', /is showing on/.test(await said('Debug overlay')), await said('Debug overlay'));
check('party overlay says why it is empty (signed out)', /sign in/i.test(await text(party)), await text(party));
check('party overlay: the app says it is drawn', /is showing on/.test(await said('Party overlay')), await said('Party overlay'));
const feed = await page(/dist\/index\.html/);
const result = (await feed('Runtime.evaluate', { expression: `window.logMonitorApi.invoke('party-overlay:test')`, awaitPromise: true, returnByValue: true })).result?.value;
check('test overlay: shown, and the answer says so', result?.ok === true && /Test pilot/.test(await text(party)), JSON.stringify(result));
if (process.argv[2]) execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-video_size', '2560x1440', '-i', process.env.DISPLAY, '-frames:v', '1', process.argv[2]]);
await sleep(14_000);
check('and gone again afterwards', !/Test pilot/.test(await text(party)));
check('no preload failed', !/Preload .* failed/.test(log), log.match(/Preload .* failed.*/)?.[0]);
console.log(failed ? `${failed} failed` : 'all passed');
stop(failed ? 1 : 0);
