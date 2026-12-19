/**
 * Where the page spends its time while the game streams:
 *   node scripts/telemetry-preview/perf.mjs <previewDir> [WxH]     (software rendering, one page)
 * Prints ms of work per second of wall clock: script, style, layout, and the whole renderer.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const root = path.resolve(process.argv[2]);
const [w, h] = (process.argv[3] ?? '1920x1080').split('x').map(Number);
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((q, r) => { const p = path.join(root, new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')); fs.existsSync(p) ? r.writeHead(200, { 'content-type': MIME[path.extname(p)] ?? 'application/octet-stream' }).end(fs.readFileSync(p)) : r.writeHead(404).end(); }).listen(0, '127.0.0.1');
await new Promise((r) => server.once('listening', r));
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'tl-perf-'));
const chrome = spawn(process.env.CHROME_PATH || 'google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const url = await new Promise((ok) => { let b = ''; chrome.stderr.on('data', (d) => { b += d; const m = b.match(/listening on (ws:\S+)/); if (m) ok(m[1]); }); });
const ws = new WebSocket(url);
await new Promise((r) => ws.on('open', r));
let id = 0;
const wait = new Map();
ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d.result); });
const send = (method, params = {}, sessionId) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params, sessionId }))));
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
const cdp = (m, p) => send(m, p, sessionId);
await cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
await cdp('Performance.enable');
await cdp('Page.navigate', { url: `http://127.0.0.1:${server.address().port}/?scene=${process.argv[4] ?? 'flight'}&play=20` });
await new Promise((r) => setTimeout(r, 4000));
console.log('animations:', (await cdp('Runtime.evaluate', { expression: "document.getAnimations().map(a => (a.animationName || a.transitionProperty) + ' ' + (a.effect.target.className.baseVal ?? a.effect.target.className)).join('; ') || 'none'", returnByValue: true })).result.value);
const metrics = async () => Object.fromEntries((await cdp('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
const a = await metrics();
await new Promise((r) => setTimeout(r, 10_000));
const b = await metrics();
const ms = (k) => ((b[k] - a[k]) * 100).toFixed(1);
console.log(`${w}x${h}, ms per second: script ${ms('ScriptDuration')}, style ${ms('RecalcStyleDuration')}, layout ${ms('LayoutDuration')}, all main-thread tasks ${ms('TaskDuration')}; style passes ${((b.RecalcStyleCount - a.RecalcStyleCount) / 10).toFixed(1)}/s, layouts ${((b.LayoutCount - a.LayoutCount) / 10).toFixed(1)}/s`);
ws.close();
chrome.kill();
server.close();
setTimeout(() => (fs.rmSync(profile, { recursive: true, force: true }), process.exit(0)), 500);
