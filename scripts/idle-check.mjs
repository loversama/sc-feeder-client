/**
 * Idle cost of the built app, per process type and per page, with the map open and closed. Report only.
 *   npm run build
 *   xvfb-run -a -s "-screen 0 2560x1440x24" sh -c 'xfwm4 --compositor=off & sleep 3; node scripts/idle-check.mjs [seconds=60]'
 * A window manager (xfwm4 here) is needed for focus to move between windows (scene B2).
 * Virtual display, --disable-gpu: drawing is done by the CPU (SwiftShader / software), so the GPU process and
 * page numbers are for comparing scenes, not what a real GPU costs. Signed out, the public website, no API.
 * For each scene: CPU % of one core for the main process, all renderers, the GPU process and utilities (from
 * /proc), then per page: time spent in tasks/script/layout (Performance.getMetrics), animation frames per
 * second (requestAnimationFrame counted from the start of the scene), visibility (/bg: the app marked the page as in
 * the background, site-background.ts), and the hottest functions of the
 * busiest page (10 s profile).
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const SECONDS = Number(process.argv[2] || 60);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-idle-'));
const logDir = path.join(dir, 'LIVE');
fs.mkdirSync(logDir);
fs.copyFileSync(path.join(root, 'test/feed/fixtures/session-5.0.205.txt'), path.join(logDir, 'Game.log'));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: path.join(logDir, 'Game.log'), gameRoot: '', gameRootMigrated: true }));
fs.writeFileSync(path.join(dir, 'window-places.json'), JSON.stringify({ version: 1, restore: false, windows: {} }));

let log = '';
const app = spawn(createRequire(import.meta.url)('electron'), ['--inspect=0', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: process.env.VOIDLOG_WEB_URL || 'https://voidlog.gg' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const stop = (code) => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), stop(1)));
const port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
/** The main process (its inspector's command line API has require): to move focus as the player would. */
const mainUrl = await until('main inspector', () => log.match(/Debugger listening on (ws:\S+)/)?.[1]);
const mainWs = new WebSocket(mainUrl);
await new Promise((r) => mainWs.on('open', r));
let mainId = 0;
const mainEval = (expression) => new Promise((r) => {
  const id = ++mainId;
  const h = (m) => { const d = JSON.parse(m); if (d.id === id) { mainWs.off('message', h); r(d.result?.result?.value); } };
  mainWs.on('message', h);
  mainWs.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true, awaitPromise: true } }));
});
const focusWindow = (part) => mainEval(`(() => { const { BrowserWindow } = require('electron'); const w = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(${JSON.stringify(part)})); if (!w) return 'none'; w.focus(); return BrowserWindow.getAllWindows().map((x) => x.webContents.getURL().split('/').pop().split('?')[0] + (x.isFocused() ? '*' : '')).join(' '); })()`);
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
const conns = new Map();
async function cdp(t) {
  if (conns.has(t.id)) return conns.get(t.id);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const wait = new Map();
  ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d.result ?? { error: d.error }); });
  const send = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  ws.on('close', () => conns.delete(t.id));
  conns.set(t.id, send);
  return send;
}
const find = (re) => until(String(re), async () => (await targets()).find((p) => re.test(p.url)));
const on = async (re, expression) => (await (await cdp(await find(re)))('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
const name = (url) => url.startsWith('https://') ? `site ${new URL(url).pathname}` : path.basename(url.split('?')[0]);

// --- /proc, by Chromium process type -------------------------------------------------------------
const tick = 100; // clock ticks per second on Linux
function procs() {
  const all = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((d) => {
    try {
      const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
      const p = f.slice(f.lastIndexOf(')') + 2).split(' ');
      const cmd = fs.readFileSync(`/proc/${d}/cmdline`, 'utf8');
      return [{ pid: +d, ppid: +p[1], t: +p[11] + +p[12], type: cmd.match(/--type=([\w-]+)/)?.[1] ?? 'main', util: cmd.match(/--utility-sub-type=([\w.]+)/)?.[1] }];
    } catch { return []; }
  });
  const mine = new Set([app.pid]);
  for (let i = 0; i < 6; i++) for (const p of all) if (mine.has(p.ppid)) mine.add(p.pid);
  const out = {};
  for (const p of all.filter((x) => mine.has(x.pid))) {
    const k = p.type === 'utility' ? `utility(${(p.util ?? '').split('.').pop()})` : p.type;
    out[k] = (out[k] ?? 0) + p.t;
  }
  return out;
}

// --- per page --------------------------------------------------------------------------------------
const COUNT_RAF = `(() => { if (!window.__rafN) { window.__rafN = 0; const r = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => r((t) => { window.__rafN++; cb(t); }); } window.__rafStart = window.__rafN; return true; })()`;
async function pageStats() {
  const res = {};
  for (const t of await targets()) {
    const send = await cdp(t);
    await send('Performance.enable');
    const m = Object.fromEntries(((await send('Performance.getMetrics'))?.metrics ?? []).map((x) => [x.name, x.value]));
    const v = (await send('Runtime.evaluate', { expression: `[document.visibilityState + (document.documentElement.hasAttribute('data-voidlog-background') ? '/bg' : ''), (window.__rafN ?? 0) - (window.__rafStart ?? 0)]`, returnByValue: true }))?.result?.value ?? ['?', 0];
    res[t.id] = { name: name(t.url), task: m.TaskDuration ?? 0, script: m.ScriptDuration ?? 0, layout: (m.LayoutDuration ?? 0) + (m.RecalcStyleDuration ?? 0), vis: v[0], raf: v[1] };
  }
  return res;
}

async function scene(label) {
  for (const t of await targets()) await (await cdp(t))('Runtime.evaluate', { expression: COUNT_RAF });
  const a = procs();
  const pa = await pageStats();
  await sleep(SECONDS * 1000);
  const b = procs();
  const pb = await pageStats();
  console.log(`\n## ${label} (${SECONDS} s idle; load average ${fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]})`);
  const types = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  console.log('  process CPU, % of one core: ' + types.map((k) => `${k} ${(((b[k] ?? 0) - (a[k] ?? 0)) / tick / SECONDS * 100).toFixed(1)}`).join(' · '));
  let hot = null;
  for (const [id, x] of Object.entries(pb)) {
    const y = pa[id];
    if (!y) continue;
    const busy = ((x.task - y.task) / SECONDS) * 100;
    console.log(`  ${x.name.padEnd(28)} ${x.vis.padEnd(11)} tasks ${busy.toFixed(1)} % · script ${(((x.script - y.script) / SECONDS) * 100).toFixed(1)} % · style+layout ${(((x.layout - y.layout) / SECONDS) * 100).toFixed(1)} % · frames ${(x.raf / SECONDS).toFixed(1)}/s`);
    if (!hot || busy > hot.busy) hot = { id, busy, name: x.name };
  }
  if (hot && hot.busy > 0.5) {
    const t = (await targets()).find((p) => p.id === hot.id);
    const send = await cdp(t);
    await send('Profiler.enable');
    await send('Profiler.setSamplingInterval', { interval: 1000 });
    await send('Profiler.start');
    await sleep(10_000);
    const { profile } = await send('Profiler.stop');
    const self = new Map();
    const byId = new Map(profile.nodes.map((n) => [n.id, n]));
    profile.samples.forEach((sid, i) => { const f = byId.get(sid).callFrame; const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop().split('?')[0]}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i]); });
    const total = profile.endTime - profile.startTime;
    console.log(`  hottest in ${hot.name} (10 s profile, own time):`);
    for (const [k, t2] of [...self].filter(([k]) => !/^\((idle|program)\)/.test(k)).sort((x, y) => y[1] - x[1]).slice(0, 8)) console.log(`    ${((t2 / total) * 100).toFixed(1).padStart(5)} %  ${k}`);
  }
}


const zyg = () => { const p = procs(); return Object.entries(p).filter(([k]) => k !== 'main' && !k.startsWith('utility')).reduce((n, [, v]) => n + v, 0); };
/** What keeps the map page busy: its running animations, canvases, and the cost with them paused. */
async function probeMap(re) {
  const info = await on(re, `(() => {
    const anims = document.getAnimations().filter((a) => a.playState === 'running');
    const by = {};
    for (const a of anims) { const k = (a.animationName || a.constructor.name) + ' on ' + ((a.effect && a.effect.target && (a.effect.target.className && a.effect.target.className.baseVal !== undefined ? a.effect.target.className.baseVal : a.effect.target.className)) || '?').toString().slice(0, 40); by[k] = (by[k] || 0) + 1; }
    return { running: anims.length, infinite: anims.filter((a) => a.effect && a.effect.getTiming().iterations === Infinity).length, by, canvases: document.querySelectorAll('canvas').length, webgl: [...document.querySelectorAll('canvas')].filter((c) => { try { return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch { return false; } }).length, visibility: document.visibilityState };
  })()`);
  console.log('  map page: ' + JSON.stringify(info));
  const s1 = zyg(); await sleep(30_000); const s2 = zyg();
  console.log(`  renderers, 30 s as is: ${((s2 - s1) / tick / 30 * 100).toFixed(1)} %`);
  await on(re, `document.getAnimations().forEach((a) => a.pause()), true`);
  const s3 = zyg(); await sleep(30_000); const s4 = zyg();
  console.log(`  renderers, 30 s with every CSS/web animation paused: ${((s4 - s3) / tick / 30 * 100).toFixed(1)} %`);
  await on(re, `document.getAnimations().forEach((a) => a.play()), true`);
}
if (process.argv[3] === 'probe') {
  await find(/dist\/index\.html/);
  await sleep(6000);
  await on(/dist\/index\.html/, `window.voidlogTelemetry.open(null)`);
  await find(/web-content\.html/);
  await on(/web-content\.html/, `window.resizeTo(1440, 900)`);
  await on(/web-content\.html/, `window.voidlogMainView.open('map')`);
  await until('map', async () => (await targets()).some((p) => /voidlog\.gg\/map/.test(p.url)));
  await sleep(12_000);
  console.log(`## map in the main window (load average ${fs.readFileSync('/proc/loadavg', 'utf8').split(' ')[0]})`);
  await probeMap(/voidlog\.gg\/map/);
  stop(0);
}

const FEED = /dist\/index\.html/, MAIN = /web-content\.html/;
await find(FEED);
await sleep(8000);
await scene('A. feed window only');

await on(FEED, `window.voidlogTelemetry.open(null)`);
await find(MAIN);
await on(MAIN, `window.resizeTo(1440, 900)`);
await on(MAIN, `window.voidlogMainView.open('map')`);
await until('map', async () => (await targets()).some((p) => /voidlog\.gg\/map/.test(p.url)));
await sleep(10_000);
console.log(`  focus: ${await focusWindow('web-content.html')}`);
await sleep(1500);
await scene('B. main window on the Map, visible and focused');

console.log(`  focus: ${await focusWindow('index.html')}`);
await sleep(1500);
await scene('B2. main window on the Map, visible, another window focused (the game in front)');
console.log(`  focus: ${await focusWindow('web-content.html')}`);

await on(MAIN, `window.voidlogMainView.open('profile')`);
await sleep(8000);
await scene('C. main window on Profile (the website view kept, map page gone)');

await on(MAIN, `window.voidlogMainView.open('telemetry')`);
await sleep(5000);
await scene('D. main window on Telemetry (game not running)');

await on(MAIN, `window.voidlogMainView.open('map')`);
await sleep(6000);
await on(MAIN, `document.querySelector('[data-test=map-popout]')?.click()`);
await until('pop-out', async () => (await targets()).some((p) => /map-window\.html/.test(p.url)));
await sleep(10_000);
await on(MAIN, `window.voidlogMainView.open('telemetry')`);
await sleep(4000);
console.log(`  focus: ${await focusWindow('map-window.html')}`);
await sleep(1500);
await scene('E. Map pop-out open and focused, main window on Telemetry');
console.log(`  focus: ${await focusWindow('index.html')}`);
await sleep(1500);
await scene('E2. Map pop-out open, another window focused (the game in front)');

await on(/map-window\.html/, `window.close()`);
await on(MAIN, `window.close()`);
await sleep(5000);
await scene('F. both closed again (feed only)');
stop(0);
