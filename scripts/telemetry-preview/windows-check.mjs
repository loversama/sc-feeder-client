/**
 * The separate Telemetry windows in the built app: opens one, two and four beside the main window, says what the
 * whole app holds and uses with each, closes one, restarts, and takes a picture. Made-up data, a fake game, a
 * throwaway profile; software drawing. Linux:
 *   xvfb-run -a -s "-screen 0 4800x1440x24" node scripts/telemetry-preview/windows-check.mjs <outDir>
 */
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const out = path.resolve(process.argv[2] ?? 'app-check');
fs.mkdirSync(out, { recursive: true });
const root = path.resolve(import.meta.dirname, '../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);

// --- fake game ---------------------------------------------------------------------------------------
const gamePort = 20000 + Math.floor(Math.random() * 20000);
const esbuild = path.join(root, 'node_modules/.bin/esbuild');
const gameJs = path.join(root, 'test/telemetry/.out/fake-game.mjs');
execFileSync(esbuild, ['test/telemetry/fake-game.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${gameJs}`, '--log-level=warning'], { cwd: root });
const game = spawn(process.execPath, [gameJs, String(gamePort), 'session'], { stdio: 'ignore' });

// --- the app -------------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-windows-'));
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: true, telemetryShare: false }));
const electron = createRequire(import.meta.url)('electron');
let appProc, log = '', port = 0;
function start() {
  port = 0;
  appProc = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
    cwd: root,
    env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9', VOIDLOG_TELEMETRY_ADDRESS: `127.0.0.1:${gamePort}` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let said = '';
  for (const s of [appProc.stdout, appProc.stderr]) s.on('data', (d) => ((log += d), (port ||= Number((said += d).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? 0))));
}
const gone = (p) => new Promise((r) => (p.exitCode !== null || p.signalCode ? r() : p.once('exit', r)));
async function stop() {
  appProc.kill('SIGTERM');
  await Promise.race([gone(appProc), sleep(8000).then(() => appProc.kill('SIGKILL'))]);
}
const done = async () => {
  fs.writeFileSync(path.join(out, 'app.log'), log);
  await stop();
  game.kill();
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
};
process.on('uncaughtException', (e) => (console.error(e), failed++, done()));
process.on('unhandledRejection', (e) => (console.error(e), failed++, done()));
const targets = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page' || t.type === 'webview');
const until = async (what, fn, ms = 20_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
    await sleep(120);
  }
};
const connect = async (t) => {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const wait = new Map();
  ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d); });
  const call = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  return { eval: async (e) => { const r = await call('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.result.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description); return r.result.result.value; }, call };
};
const pagesOf = async (re) => (await targets()).filter((t) => re.test(t.url));
const find = (re) => until(`window ${re}`, async () => (await targets()).find((t) => re.test(t.url)), 45_000).then(connect);
const shot = (name) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', process.env.SCREEN ?? '4800x1440', '-i', process.env.DISPLAY, '-frames:v', '1', path.join(out, `${name}.png`)]);


/** The app's own processes: what they hold (PSS, shared memory counted once) and their CPU over `ms`. */
function processes() {
  const all = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((d) => {
    try {
      const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8');
      const p = f.slice(f.lastIndexOf(')') + 2).split(' ');
      return [{ pid: +d, ppid: +p[1], t: +p[11] + +p[12] }];
    } catch {
      return [];
    }
  });
  const mine = new Set([appProc.pid]);
  for (let i = 0; i < 6; i++) for (const p of all) if (mine.has(p.ppid)) mine.add(p.pid);
  return all.filter((p) => mine.has(p.pid)).map((p) => {
    let pss = 0;
    try {
      pss = Number(fs.readFileSync(`/proc/${p.pid}/smaps_rollup`, 'utf8').match(/^Pss:\s+(\d+)/m)?.[1] ?? 0);
    } catch {
      /* gone meanwhile */
    }
    return { ...p, pss };
  });
}
async function measure(label, ms = 30_000) {
  await sleep(8000);
  const a = processes();
  await sleep(ms);
  const b = processes();
  const cpu = b.reduce((n, p) => n + p.t - (a.find((x) => x.pid === p.pid)?.t ?? p.t), 0) / (ms / 1000);
  const mb = b.reduce((n, p) => n + p.pss, 0) / 1024;
  console.log(`     ${label}: ${Math.round(mb)} MB in ${b.length} processes, ${cpu.toFixed(1)} % of one core`);
}

start();
await until('devtools port', () => port, 45_000);
let feed = await find(/dist\/index\.html/);
await until('button', () => feed.eval(`document.querySelector('.tb')?.classList.contains('live')`));
await feed.eval(`document.querySelector('.tb').click()`);
let main = await find(/web-content\.html/);
const panels = (w) => until('instruments', () => w.eval(`!!document.querySelector('.tl-panel, .tlp .main > *')`));
await panels(main);
const tab = (w, name) => w.eval(`[...document.querySelectorAll('.rail button')].find((b) => b.textContent.trim() === '${name}').click()`);
const chosen = (w) => w.eval(`document.querySelector('.rail button[aria-selected=true]')?.textContent.trim()`);
const separate = () => pagesOf(/telemetry\.html/);
/** The separate window with this number (none in the address: the first). */
const nth = async (n) => connect(await until(`window ${n}`, async () => (await separate()).find((t) => Number(new URL(t.url).searchParams.get('w') || 1) === n)));
async function another(name, expect) {
  await tab(main, name);
  await main.eval(`document.querySelector('.tlp .ib').click()`);
  await until(`${expect} windows`, async () => (await separate()).length === expect);
  const w = await nth(expect);
  await panels(w);
  check(`window ${expect} opens on ${name}`, (await chosen(w)) === name, await chosen(w));
  return w;
}
await tab(main, 'Pilot');
await measure('main window only');
await another('Crew', 1);
await tab(main, 'Pilot');
await measure('main window + 1');
await another('Log', 2);
await tab(main, 'Pilot');
await measure('main window + 2');
check('the main window still shows Telemetry', await main.eval(`!!document.querySelector('.tl-panel') && !/own window\./.test(document.body.innerText)`));
const box = (w) => w.eval(`[screenX, screenY, outerWidth, outerHeight]`);
const over = (a, b) => a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
const boxes = [await box(main), await box(await nth(1)), await box(await nth(2))];
check('both opened clear of the main window and of each other', !over(boxes[1], boxes[0]) && !over(boxes[2], boxes[0]) && !over(boxes[1], boxes[2]), JSON.stringify(boxes));
await sleep(2500);
shot('main-and-two');
await another('Minimal', 3);
await another('On foot', 4);
await tab(main, 'Pilot');
await measure('main window + 4');
await main.eval(`document.querySelector('.tlp .ib').click()`);
await sleep(1500);
check('a fifth click opens none', (await separate()).length === 4);
await (await nth(3)).eval(`window.close()`);
await until('three left', async () => (await separate()).length === 3);
check('closing one leaves the others', true);

await sleep(1500);
await stop();
start();
await until('devtools port', () => port, 45_000);
await until('windows back', async () => (await separate()).length === 3, 45_000);
await sleep(2000);
check('after a restart the open ones are back, not the closed one', (await separate()).length === 3);
const back = [];
for (const n of [1, 2, 4]) back.push(await chosen(await nth(n)));
check('each on its own tab', back.join() === 'Crew,Log,On foot', back.join());
await done();
