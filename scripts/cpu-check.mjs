/**
 * What the app costs while the game streams, with everything on (recording, log diff, both overlays, Telemetry
 * page) and a settings file as large as a long-time user's. Linux, under Xvfb, after a production build:
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/cpu-check.mjs [profile.cpuprofile]
 * Drawing is done by the CPU here, so the page figures are only good for comparing; the main process is real.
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
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-cpu-'));
const profileCache = Object.fromEntries(Array.from({ length: 550 }, (_, i) => [`player_${i}`, { name: `player_${i}`, org: 'TEST', avatar: `https://example.invalid/media/${i}/avatar.png`.padEnd(150, 'x'), timestamp: 1_750_000_000_000 + i, status: 'ok', enlisted: 'Jan 1, 2950' }]));
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: true, telemetryShare: true, telemetryRecord: true, logDiffEnabled: true, overlayEnabled: true, overlayAlwaysShow: true, partyOverlayEnabled: true, profileCache }, null, '\t'));
console.log(`settings file: ${Math.round(fs.statSync(path.join(dir, 'config.json')).size / 1024)} KB`);
const app = spawn(createRequire(import.meta.url)('electron'), ['--inspect=0', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9', VOIDLOG_TELEMETRY_ADDRESS: `127.0.0.1:${gamePort}` }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
let log = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const stop = (code) => { try { process.kill(-app.pid, 'SIGKILL'); } catch {} game.kill(); fs.rmSync(dir, { recursive: true, force: true }); process.exit(code); };
process.on('uncaughtException', (e) => (console.error(e, log.slice(-1500)), stop(1)));
const until = async (fn, ms = 40_000) => { for (const end = Date.now() + ms; ; await sleep(200)) { const v = await Promise.resolve(fn()).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${fn}`); } };
const connect = async (url) => { const ws = new WebSocket(url); await new Promise((r) => ws.on('open', r)); let id = 0; const wait = new Map(); ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d.result); }); return (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params })))); };
const port = await until(() => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
const main = await connect(await until(() => log.match(/Debugger listening on (ws:\S+)/)?.[1]));
const page = async (re) => connect((await until(async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((t) => re.test(t.url)))).webSocketDebuggerUrl);

const procs = () => {
  const all = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((d) => { try { const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); const p = f.slice(f.lastIndexOf(')') + 2).split(' '); return [{ pid: +d, ppid: +p[1], t: +p[11] + +p[12] }]; } catch { return []; } });
  const mine = new Set([app.pid]);
  for (let i = 0; i < 6; i++) for (const p of all) if (mine.has(p.ppid)) mine.add(p.pid);
  return { main: all.find((p) => p.pid === app.pid)?.t ?? 0, pages: all.filter((p) => mine.has(p.pid) && p.pid !== app.pid).reduce((n, p) => n + p.t, 0) };
};
const measure = async (label, s = 10) => {
  const a = procs();
  await sleep(s * 1000);
  const b = procs();
  console.log(`${label}: main ${((b.main - a.main) / s).toFixed(1)} %, drawing and pages ${((b.pages - a.pages) / s).toFixed(1)} % of one core`);
};
await until(() => /Telemetry status \w+ → streaming/.test(log));
await sleep(6000);
await measure('feed and overlays');
const feed = await page(/dist\/index\.html/);
await feed('Runtime.evaluate', { expression: 'window.voidlogTelemetry.open(null)' });
await sleep(5000);
await main('Profiler.enable');
await main('Profiler.setSamplingInterval', { interval: 500 });
await main('Profiler.start');
await measure('with the Telemetry page');
const { profile } = await main('Profiler.stop');
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(profile));
const self = new Map();
const byId = new Map(profile.nodes.map((n) => [n.id, n]));
profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const k = `${f.functionName || '(anonymous)'} ${f.url.split('/').pop()}:${f.lineNumber + 1}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i]); });
const total = profile.endTime - profile.startTime;
console.log('main process, own time:');
for (const [k, t] of [...self].filter(([k]) => !/^\(idle\)|^\(program\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 16)) console.log(`  ${((t / total) * 100).toFixed(1).padStart(5)} %  ${k}`);
stop(0);
