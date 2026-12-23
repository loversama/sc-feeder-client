// The built app (vite build first) started for real, to see which of the two windows open.
// xvfb-run -a -s "-screen 0 1920x1080x24" timeout 600 node test/window-places/built-app.mjs [1920|1366]
// The timeout goes INSIDE xvfb-run: outside, it takes the display away while the app still runs, which then
// aborts and writes a crash file of a gigabyte. The app is started with no core dump for the same reason.
// Guest mode, throw-away profile, nothing but this PC reachable. Run with a display.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const root = path.resolve(import.meta.dirname, '../..');
const require = createRequire(`${root}/package.json`);
const { WebSocket } = require('ws');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = process.env.OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), 'windows-'));
const size = process.argv[2] ?? '1920';
const profile = (signedOut = false) => {
  const dir = fs.mkdtempSync(path.join(out, 'profile-'));
  if (!signedOut) fs.writeFileSync(`${dir}/config.json`, JSON.stringify({ guestModePreference: true }));
  return dir;
};
const argsFor = (dir, extra) => ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost', ...extra];
const env = { ...process.env, NODE_ENV: 'production', CI: '1', HTTPS_PROXY: 'http://127.0.0.1:9', https_proxy: 'http://127.0.0.1:9' };
const E = `(globalThis.__vl ?? (globalThis.__vl = process.getBuiltinModule('node:module').createRequire(process.execPath + '.' + Math.random() + '/x.js')('electron')))`;

// The app always ends first, and only then may this script (and with it the display) go.
const apps = new Map();
let ending = false;
async function end(code, why) {
  if (ending) return;
  ending = true;
  if (why) console.log(why);
  for (const app of apps.keys()) app.kill('SIGKILL');
  await Promise.all(apps.values());
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => void end(1, `stopped by ${signal}`));
for (const event of ['uncaughtException', 'unhandledRejection']) process.on(event, (e) => void end(1, e?.stack ?? String(e)));

const results = [];
async function start(dir, extra = []) {
  let log = '';
  const runFile = path.join(out, `run-${(start.n = (start.n ?? 0) + 1)}.log`);
  const t0 = Date.now();
  const app = spawn('prlimit', ['--core=1:1', require('electron'), '--inspect=0', ...argsFor(dir, extra)], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [app.stdout, app.stderr]) s.on('data', (x) => ((log += x), fs.appendFileSync(runFile, x)));
  const gone = new Promise((r) => app.on('exit', (code, signal) => {
    // Anything but our own kill, or a Quit ending with 0, is a fault of the app.
    if (signal ? signal !== 'SIGKILL' : code !== 0) console.log(`FAIL the app ended with ${signal ?? code}`), results.push(false);
    r();
  }));
  apps.set(app, gone);
  gone.then(() => apps.delete(app));
  let address;
  for (let i = 0; i < 300 && !(address = log.match(/Debugger listening on (ws:\S+)/)?.[1]); i++) await sleep(100);
  // Not before the app's own code runs: earlier, the debugger only reaches Node's start-up.
  for (let i = 0; i < 300 && !/\[ServerConfig\]/.test(log); i++) await sleep(20);
  const ws = new WebSocket(address);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const waiting = new Map();
  ws.on('message', (m) => { const x = JSON.parse(m); waiting.get(x.id)?.(x); waiting.delete(x.id); });
  const send = (method, params) => new Promise((done) => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method, params })); });
  const main = async (expression) => (await Promise.race([send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }), sleep(8000).then(() => ({}))])).result?.result?.value;
  // As early as possible, before the app makes its tray: note the tray, its menu and when windows come on screen.
  await main(`(() => { const T = ${E}.Tray.prototype; const set = T.setContextMenu; T.setContextMenu = function (m) { globalThis.__tray = this; globalThis.__menu = m; return set.call(this, m); }; globalThis.__shown = []; ${E}.app.on('browser-window-created', (_e, w) => (w.webContents.openDevTools = () => {}, w).on('show', () => globalThis.__shown.push([w.webContents.getURL().split('/').pop(), Date.now()]))); })()`);
  const windows = () => main(`${E}.BrowserWindow.getAllWindows().map((w) => ({ url: w.webContents.getURL().split('/').pop().split('#')[0], visible: w.isVisible(), focused: w.isFocused(), b: w.getBounds() }))`);
  const named = async () => {
    const all = (await windows()) ?? [];
    return { feed: all.find((w) => w.url === 'index.html'), big: all.find((w) => w.url === 'web-content.html') };
  };
  const shows = async () => { const n = await named(); return `${n.feed?.visible ? 'feed' : ''}${n.feed?.visible && n.big?.visible ? '+' : ''}${n.big?.visible ? 'big' : ''}` || 'nothing'; };
  const api = {
    dir, main, named, shows, t0, log: () => log,
    close: (url) => main(`${E}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes('${url}'))?.close()`),
    tray: () => main(`globalThis.__tray.emit('click')`),
    menu: (label) => main(`globalThis.__menu.items.find((i) => i.label === '${label}').click()`),
    /** Each window as drawn, with its place: put together into one picture of the screen afterwards. */
    picture: async (name) => {
      const parts = await main(`(async () => Promise.all(${E}.BrowserWindow.getAllWindows().filter((w) => w.isVisible()).map(async (w) => ({ url: w.webContents.getURL().split('/').pop(), b: w.getBounds(), png: (await w.webContents.capturePage()).toPNG().toString('base64') }))))()`);
      const screen = await main(`${E}.screen.getPrimaryDisplay().workArea`);
      fs.writeFileSync(path.join(out, `${name}.json`), JSON.stringify({ screen, parts }));
    },
    quit: async () => {
      const at = Date.now();
      await main(`setTimeout(() => globalThis.__menu.items.find((i) => i.label === 'Quit').click(), 100)`);
      ws.close(); // a process with a debugger attached waits for it at its end
      const ended = await Promise.race([gone.then(() => true), sleep(15000).then(() => false)]);
      if (!ended) console.log(`     (did not end within 15 s of Quit: killed)`);
      else if (process.env.TIMES) console.log(`     (quit took ${Date.now() - at} ms)`);
      app.kill('SIGKILL');
    },
    kill: async () => { app.kill('SIGKILL'); await gone; ws.close(); },
  };
  for (let i = 0; i < 100 && !(await main(`!!globalThis.__tray || ${E}.BrowserWindow.getAllWindows().length === 1`)); i++) await sleep(200);
  // Until the windows are up (hidden starts: none will), then a moment for the second one.
  for (let i = 0; i < 100 && (extra.includes('--hidden') ? !(await named()).feed : (await shows()) === 'nothing'); i++) await sleep(200);
  await sleep(Number(process.env.SETTLE ?? 3000));
  return api;
}

const check = (what, got, want) => { results.push(got === want); console.log(`${got === want ? 'ok  ' : 'FAIL'} ${what}: ${got}${got === want ? '' : ` (wanted ${want})`}`); };
const saved = (dir) => JSON.parse(fs.readFileSync(`${dir}/window-places.json`, 'utf8'));
const box = (b) => (b ? `${b.width}x${b.height}+${b.x}+${b.y}` : '-');

// 1. first start
const dir = profile();
let a = await start(dir);
check('first start', await a.shows(), 'feed+big');
let n = await a.named();
console.log('     feed', box(n.feed?.b), 'big', box(n.big?.b), 'focus on', n.feed?.focused ? 'feed' : n.big?.focused ? 'big' : 'neither');
const times = await a.main('globalThis.__shown');
for (const [url, at] of times ?? []) console.log(`     ${url} on screen ${at - a.t0} ms after the start`);
const edges = (b) => `top ${b?.y} bottom ${b ? b.y + b.height : '-'}`;
check('same top and bottom edge', edges(n.big?.b), edges(n.feed?.b));
await a.picture(`first-start-${size}`);
await a.quit();

// 2. each of the three, after quitting from the tray
a = await start(dir);
check('both were open', await a.shows(), 'feed+big');
await a.close('web-content.html'); await sleep(1000);
await a.quit();
a = await start(dir);
check('only the feed was open', await a.shows(), 'feed');
await a.tray(); await sleep(1500);
check('tray click adds no window', await a.shows(), 'feed');
await a.menu('Telemetry'); await sleep(4000);
await a.close('index.html'); await sleep(1000);
await a.quit();
a = await start(dir);
check('only the big window was open', await a.shows(), 'big');
check('the feed runs hidden', String(!!(await a.named()).feed), 'true');
const second = spawn('prlimit', ['--core=1:1', require('electron'), ...argsFor(dir, [])], { cwd: root, env, stdio: 'ignore' });
await new Promise((r) => second.on('exit', r)); await sleep(1500);
check('second start brings only what was open', await a.shows(), 'big');
await a.close('web-content.html'); await sleep(1000);
await a.tray(); await sleep(5000);
check('both closed, tray click', await a.shows(), 'feed+big');
await a.close('web-content.html'); await a.close('index.html'); await sleep(1000);
await a.quit();
a = await start(dir);
check('neither was open at the end', await a.shows(), 'feed+big');

// 3. killed
await a.close('index.html'); await sleep(1500);
await a.kill();
a = await start(dir);
check('killed with only the big window open', await a.shows(), 'big');
await a.quit();

// 4. started with Windows
a = await start(dir, ['--hidden']);
check('--hidden', await a.shows(), 'nothing');
await a.tray(); await sleep(6000);
check('--hidden, then the tray', await a.shows(), 'big');
await a.quit();
a = await start(dir, ['--hidden']);
await a.quit();
a = await start(dir);
check('--hidden and quit again changes nothing', await a.shows(), 'big');
await a.quit();

// 5. damaged file, restore off, the update from a version without the mark
fs.writeFileSync(`${dir}/window-places.json`, '{"windows": {"feed": ');
a = await start(dir);
check('damaged file', await a.shows(), 'feed+big');
await a.close('web-content.html'); await sleep(1000);
await a.quit();
const old = saved(dir);
delete old.bothOnce;
fs.writeFileSync(`${dir}/window-places.json`, JSON.stringify(old));
a = await start(dir);
check('first start after the update (no mark)', await a.shows(), 'feed+big');
await a.close('web-content.html'); await sleep(1000);
await a.quit();
fs.writeFileSync(`${dir}/window-places.json`, JSON.stringify({ ...saved(dir), restore: false }));
a = await start(dir);
check('"restore windows" off', await a.shows(), 'feed+big');
await a.quit();

// 6. signed out: the sign-in window alone, then both
a = await start(profile(true));
const pages = () => a.main(`${E}.BrowserWindow.getAllWindows().map((w) => w.webContents.getURL().split('/').pop()).join()`);
const signIn = await pages();
check('signed out: one window, the sign-in', String(signIn.includes('login') && !signIn.includes(',')), 'true');
console.log('     ', signIn);
await a.close(signIn.split('#')[0]); await sleep(8000);
check('after it, both', await a.shows(), 'feed+big');
await a.quit();

console.log(`${results.filter(Boolean).length} of ${results.length} ok, pictures and profiles in ${out}`);
process.exit(results.every(Boolean) ? 0 : 1);
