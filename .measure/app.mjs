/**
 * The built app itself, signed out, on a virtual display, with a made-up Game.log: console errors of every window,
 * layout jumps while switching tabs, and while new events arrive. Nothing outside this PC is asked for.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-audit-'));
fs.mkdirSync(path.join(dir, 'LIVE'));
const log = path.join(dir, 'LIVE', 'Game.log');
const fixture = fs.readFileSync(path.join(root, 'test/feed/fixtures/session-5.0.205.txt'), 'utf8');
fs.writeFileSync(log, fixture);
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: log, gameRoot: '', gameRootMigrated: true }));
fs.writeFileSync(path.join(dir, 'window-places.json'), JSON.stringify({ version: 1, restore: false, windows: {} }));

let out = '';
const app = spawn(createRequire(import.meta.url)('electron'), ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (out += d));
const stop = () => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} fs.rmSync(dir, { recursive: true, force: true }); };
process.on('uncaughtException', (e) => (console.error(e, out.slice(-1500)), stop(), process.exit(1)));
process.on('unhandledRejection', (e) => { throw e; });

let port;
for (let i = 0; i < 200 && !port; i++) (await sleep(200), (port = out.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]));
const WATCH = `window.__shift = window.__shift || (() => { const s = []; new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) s.push({ v: +e.value.toFixed(4), who: (e.sources || []).map((x) => x.node?.className || x.node?.nodeName).join('|').slice(0, 80) }); })).observe({ type: 'layout-shift' }); return s; })(); 1`;
const pages = new Map();
const errors = {};
async function attach() {
  for (const t of await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())) {
    if (t.type !== 'page' || pages.has(t.id)) continue;
    const name = t.url.split('/').pop().split(/[?#]/)[0] || t.url;
    const ws = new WebSocket(t.webSocketDebuggerUrl);
    await new Promise((r) => ws.on('open', r));
    let id = 0;
    const wait = new Map();
    const add = (text) => { const k = `${name}: ${String(text).slice(0, 200)}`; errors[k] = (errors[k] || 0) + 1; };
    ws.on('message', (m) => {
      const d = JSON.parse(m);
      if (d.id) return wait.get(d.id)?.(d.result);
      if (d.method === 'Runtime.exceptionThrown') add(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
      if (d.method === 'Runtime.consoleAPICalled' && /error|warning/.test(d.params.type)) add(d.params.args.map((a) => a.value ?? a.description).join(' '));
    });
    const send = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
    await send('Runtime.enable');
    pages.set(t.id, { name, send, shot: async (n) => { const r = await send('Page.captureScreenshot', { format: 'png' }); const d = path.join(root, '.measure', 'pics'); fs.mkdirSync(d, { recursive: true }); fs.writeFileSync(path.join(d, `${n}.png`), Buffer.from(r.data, 'base64')); }, js: async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true }))?.result?.value });
  }
}
const main = () => [...pages.values()].find((p) => /^(index\.html)?$|localhost/.test(p.name));
const jumps = async (what) => { const s = await main().js('window.__shift.splice(0)'); console.log(JSON.stringify({ name: `app ${what}`, jumps: s.length, jumpSum: +s.reduce((a, x) => a + x.v, 0).toFixed(3), jumped: [...new Set(s.map((x) => x.who))].slice(0, 5) })); };

await sleep(6000);
await attach();
if (!main()) throw new Error(`no main window: ${[...pages.values()].map((p) => p.name)}`);
await main().js(WATCH);
for (const tab of ['Spending', 'Controls', 'Feed', 'Spending', 'Feed']) {
  await main().js(`[...document.querySelectorAll('.main-tab')].find((b) => b.textContent.trim() === '${tab}')?.click()`);
  await sleep(2500);
  await attach();
  await jumps(`to ${tab}`);
}
// the whole app (main, windows, GPU process), from /proc: ms of one core per second
const cpu = () => fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).reduce((sum, d) => {
  try { const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8').replace(/^.*\) /, '').split(' '); return Number(f[2]) === app.pid ? sum + Number(f[11]) + Number(f[12]) : sum; } catch { return sum; }
}, 0) * 10;
await main().send('Performance.enable');
const task = async () => (await main().send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000;
const cost = async (name, during) => {
  const t0 = Date.now(), c0 = cpu(), r0 = await task();
  await during();
  const s = (Date.now() - t0) / 1000;
  console.log(JSON.stringify({ name: `app ${name}`, seconds: Math.round(s), wholeAppMsPerSecond: +((cpu() - c0) / s).toFixed(1), mainWindowMsPerSecond: +((await task() - r0) / s).toFixed(1) }));
};
const rows = () => main().js(`document.querySelectorAll('.kill-feed-container *').length`);
await sleep(5000);
await cost('signed out, quiet', () => sleep(20_000));
const before = await rows();
const lines = fixture.split('\n').filter(Boolean);
await cost('signed out, the log written again', async () => {
  for (let i = 0; i < lines.length; i += Math.ceil(lines.length / 20)) {
    fs.appendFileSync(log, lines.slice(i, i + Math.ceil(lines.length / 20)).map((l) => l.replace(/^<[^>]+>/, `<${new Date().toISOString()}>`)).join('\n') + '\n');
    await sleep(1000);
  }
});
console.log(JSON.stringify({ name: 'app events appended', lines: lines.length, feedNodesBefore: before, feedNodesAfter: await rows() }));
await jumps('while events arrive');
await main().shot('app-feed');
await main().js('window.logMonitorApi.openSettingsWindow?.()');
await sleep(4000);
await attach();
await sleep(5000);
for (const p of pages.values()) if (p !== main()) await p.shot(`app-${p.name.replace(/\W+/g, '-')}`);
console.log(JSON.stringify({ name: 'app console', windows: [...pages.values()].map((p) => p.name), errors }));
stop();
process.exit(0);
