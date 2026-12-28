#!/usr/bin/env node
/**
 * The search dropdown of the big window, in the real app, with the system's own mouse and keyboard (XTEST on Linux,
 * user32 on Windows) and pictures of the screen. The website and the search are stand-ins on this PC: nothing is
 * asked of voidlog.gg.
 *
 *   npx vite build && node scripts/search-drop-check.mjs [shots dir]     (Linux: under xvfb-run with a window manager, needs libXtst)
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.resolve(process.argv[2] || path.join(os.tmpdir(), 'search-drop-shots'));
fs.mkdirSync(shots, { recursive: true });
const WIN = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// --- stand-ins ----------------------------------------------------------------------------------
const examples = JSON.parse(fs.readFileSync(path.join(root, 'test/search/examples.json'), 'utf8'));
// SEARCH_DROP_ANSWER: a saved search answer, to see the dropdown with many results (release-look.mjs)
const many = process.env.SEARCH_DROP_ANSWER;
const answer = many ? JSON.parse(fs.readFileSync(many, 'utf8')) : Object.values(examples).find((a) => a.results?.length >= 3 && !a.similar);
const serve = (port, handler) => new Promise((r) => { const s = http.createServer(handler).listen(port, '127.0.0.1', () => r(s)); });
const json = (res, body) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(body)); };
const site = await serve(0, (q, res) => {
  if (q.url.startsWith('/wiki-index')) return json(res, { armour: ['TEST_Helmet'], weapons: {}, searchKinds: ['item', 'material'] });
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html><title>stand-in</title><body style="margin:0;height:100vh;color:#fff;font:24px sans-serif;background:repeating-linear-gradient(135deg,#064 0 60px,#046 60px 120px)"><div style="padding:24px">STAND-IN WEBSITE ${q.url.split('?')[0].replace(/[<>&]/g, '')}</div>`);
});
// The address a development run of the app searches at.
const api = await serve(5324, (q, res) => (q.url.startsWith('/api/search/all') ? json(res, answer) : ((res.statusCode = 404), res.end())));

// --- the system's mouse, keyboard and screen ------------------------------------------------------
const XTEST = `
import ctypes, sys, time
x, t = ctypes.CDLL('libX11.so.6'), ctypes.CDLL('libXtst.so.6')
x.XOpenDisplay.restype = ctypes.c_void_p
x.XStringToKeysym.restype = ctypes.c_ulong
x.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]; x.XFlush.argtypes = [ctypes.c_void_p]
t.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
t.XTestFakeButtonEvent.argtypes = t.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
d = x.XOpenDisplay(None)
def done(): x.XFlush(d); time.sleep(0.06)
def key(name):
    code = x.XKeysymToKeycode(d, x.XStringToKeysym(name.encode()))
    t.XTestFakeKeyEvent(d, code, 1, 0); t.XTestFakeKeyEvent(d, code, 0, 0); done()
if sys.argv[1] == 'click':
    t.XTestFakeMotionEvent(d, 0, int(sys.argv[2]), int(sys.argv[3]), 0); done()
    t.XTestFakeButtonEvent(d, 1, 1, 0); done(); t.XTestFakeButtonEvent(d, 1, 0, 0); done()
elif sys.argv[1] == 'type':
    for c in sys.argv[2]: key(c)
else: key(sys.argv[2])
`;
const powershell = (script) => execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { timeout: 60_000 });
const USER32 = `Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e);'; [W.U]::SetProcessDPIAware() | Out-Null;`;
const SENDKEYS = { Down: '{DOWN}', Return: '{ENTER}', Escape: '{ESC}' };
const click = (x, y) =>
  WIN ? powershell(`${USER32} [W.U]::SetCursorPos(${x},${y}); Start-Sleep -m 80; [W.U]::mouse_event(2,0,0,0,[System.UIntPtr]::Zero); Start-Sleep -m 60; [W.U]::mouse_event(4,0,0,0,[System.UIntPtr]::Zero)`)
      : execFileSync('python3', ['-c', XTEST, 'click', String(x), String(y)]);
const type = (text) =>
  WIN ? powershell(`Add-Type -AssemblyName System.Windows.Forms; foreach ($c in '${text}'.ToCharArray()) { [System.Windows.Forms.SendKeys]::SendWait($c); Start-Sleep -m 60 }`)
      : execFileSync('python3', ['-c', XTEST, 'type', text]);
const press = (name) =>
  WIN ? powershell(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${SENDKEYS[name]}')`)
      : execFileSync('python3', ['-c', XTEST, 'key', name]);
function picture(name) {
  const file = path.join(shots, `${name}.png`);
  if (WIN) powershell(`${USER32} Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $s=[System.Windows.Forms.SystemInformation]::VirtualScreen; $b=New-Object System.Drawing.Bitmap $s.Width,$s.Height; [System.Drawing.Graphics]::FromImage($b).CopyFromScreen($s.Location,[System.Drawing.Point]::Empty,$s.Size); $b.Save('${file}')`);
  else try { execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'x11grab', '-video_size', '1920x1080', '-i', process.env.DISPLAY, '-frames:v', '1', file]); } catch { console.log('no picture: ffmpeg is not here'); }
}

// --- the app ------------------------------------------------------------------------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-drop-'));
fs.mkdirSync(path.join(dir, 'LIVE'));
fs.writeFileSync(path.join(dir, 'LIVE', 'Game.log'), '');
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: path.join(dir, 'LIVE', 'Game.log'), gameRoot: '', gameRootMigrated: true }));
let log = '';
const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, [root, `--user-data-dir=${dir}`, '--remote-debugging-port=0', ...(WIN ? [] : ['--no-sandbox', '--disable-gpu'])], {
  detached: !WIN,
  env: { ...process.env, CI: '1', NODE_ENV: 'development', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}`, XDG_CONFIG_HOME: dir, XDG_CACHE_HOME: path.join(dir, 'cache') },
});
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const gone = new Promise((r) => app.on('exit', r));
const kill = (signal) => { try { if (WIN) execFileSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { stdio: 'ignore' }); else process.kill(-app.pid, signal); } catch {} };
async function end(code) {
  kill('SIGTERM');
  await Promise.race([gone, sleep(8000).then(() => kill('SIGKILL'))]);
  site.close();
  api.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  if (code) console.log(log.split('\n').slice(-30).join('\n'));
  process.exit(code);
}
setTimeout(() => { console.log('FAIL: it took longer than 5 minutes'); void end(1); }, 300_000);

async function until(what, f, ms = 30_000) {
  for (const stop = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve().then(f).catch(() => null);
    if (v) return v;
    if (Date.now() > stop) throw new Error(`timed out: ${what}`);
  }
}
let failed = 0;
const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failed++; };

try {
  const port = await until('devtools', () => log.match(/127\.0\.0\.1:(\d+)\/devtools/)?.[1], 90_000);
  const pages = async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).filter((t) => t.type === 'page');
  const connect = async (match) => {
    const target = await until(String(match), async () => (await pages()).find((p) => match.test(p.url)), 60_000);
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    let id = 0;
    const waiting = new Map();
    ws.addEventListener('message', (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d.result); waiting.delete(d.id); });
    return (expression) => new Promise((r) => { const n = ++id; waiting.set(n, (result) => r(result?.result?.value)); ws.send(JSON.stringify({ id: n, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } })); });
  };

  const feed = await connect(/dist[/\\]index\.html/);
  await sleep(3000);
  await feed('window.voidlogTelemetry.open(null)');
  const main = await connect(/web-content\.html/);
  await sleep(3000);
  await main(`window.voidlogMainView.open('wiki')`);
  await until('the stand-in website', async () => (await pages()).some((p) => /127\.0\.0\.1:\d+\/wiki/.test(p.url)));
  await sleep(1500);

  /** A point of a window on the screen, in the screen's own pixels. */
  const spot = (js) => main(`(()=>{const [x,y]=${js};return [Math.round((screenX+x)*devicePixelRatio), Math.round((screenY+y)*devicePixelRatio)]})()`);
  const inField = () => spot(`(r=>[r.x+40,r.y+r.height/2])(document.querySelector('.find input').getBoundingClientRect())`);
  const field = () => main(`({ q: document.querySelector('.find input').value, focused: document.activeElement === document.querySelector('.find input') && document.hasFocus() })`);
  let drop = null;
  const shown = async () => {
    drop ??= await connect(/search-drop\.html/);
    return drop(`({ rows: document.querySelectorAll('[data-path]').length, width: innerWidth, height: innerHeight, hidden: document.hidden, first: document.querySelector('.sel')?.dataset.path ?? '' })`);
  };
  // a page that is hidden at once may never hear of its last size
  const closed = async () => (({ rows, height, hidden }) => height <= 1 || (hidden && rows === 0))(await shown());
  const open = async (text) => {
    click(...(await inField()));
    await sleep(400);
    type(text);
    await until('the dropdown with results', async () => (await shown()).rows > 0).catch(async (err) => {
      console.log('field', JSON.stringify(await field()), 'dropdown', JSON.stringify(await shown()), JSON.stringify(await drop(`(document.body.innerText || '').slice(0, 200)`)));
      throw err;
    });
    await sleep(600);
  };
  const paths = async () => (await pages()).map((p) => new URL(p.url)).filter((u) => u.hostname === '127.0.0.1').map((u) => u.pathname);

  await open('gl');
  let s = await shown();
  check(s.rows > 0 && s.height > 100, `typing opens the dropdown: ${s.rows} rows, ${s.width} x ${s.height}`);
  check((await field()).focused, 'the keyboard stays in the field');
  picture('1-dropdown-over-website');

  const first = s.first;
  press('Down');
  await sleep(400);
  check((await shown()).first !== first, 'arrow keys move the picked row');

  // a real click on the second row
  const row = await drop(`(()=>{const e=[...document.querySelectorAll('[data-path]')][1],r=e.getBoundingClientRect();return {x:r.x+30,y:r.y+r.height/2,path:e.dataset.path}})()`);
  const top = await main(`document.querySelector('.mw-bar').offsetHeight`); // the dropdown hangs from the bar, over any notice
  click(...(await spot(`[innerWidth-${s.width}+${row.x}, ${top}+${row.y}]`)));
  await sleep(2500);
  check((await paths()).includes(row.path.split('?')[0]), `a click on a row opens its page ${row.path}`);
  check((await closed()) && (await field()).q === '', 'and the dropdown is closed, the field empty');
  picture('2-after-click-on-a-row');

  await open('gl');
  const picked = (await shown()).first;
  press('Return');
  await sleep(2500);
  check((await paths()).includes(picked.split('?')[0]) && (await closed()), `Enter opens the picked page ${picked}`);

  await open('gl');
  click(...(await spot('[60, innerHeight - 60]')));
  await sleep(800);
  check((await closed()) && (await field()).q === 'gl', 'a click on the page closes it, the text stays');
  click(...(await inField()));
  await until('the dropdown again', async () => (await shown()).rows > 0);
  check(!(await closed()) && (await field()).focused, 'a click in the field opens it again');
  press('Escape');
  await sleep(800);
  check((await closed()) && (await field()).q === '', `Escape closes it and empties the field (${JSON.stringify([await shown(), await field()])})`);

  await main(`window.voidlogMainView.open('telemetry')`);
  await sleep(2000);
  await open('gl');
  check((await shown()).height > 100, 'it hangs over Telemetry the same way');
  picture('3-dropdown-over-telemetry');

  press('Escape');
  await sleep(600);
  // the player's usual window, and the narrowest
  for (const [width, height] of [[1280, 842], [420, 842]]) {
    await main(`(window.resizeTo(${width}, ${height}), window.moveTo(0, 0), 1)`);
    await sleep(1500);
    await open('gl');
    const at = await shown();
    const room = await main(`[innerWidth, innerHeight]`);
    check(at.rows > 0 && at.width <= room[0] + 1 && at.height <= room[1], `the dropdown fits the window at ${room.join(' x ')}: ${at.rows} rows, ${at.width} x ${at.height}`);
    picture(`4-dropdown-${width}x${height}`);
    press('Escape');
    await sleep(600);
  }
  api.closeAllConnections();
  api.close();
  click(...(await inField()));
  await sleep(400);
  type('gl');
  await until('the dropdown saying so', async () => (await shown()).height > 40 && (await drop(`document.body.innerText`)).includes('did not answer'));
  await sleep(600);
  check(true, 'a search that cannot be reached is said in the dropdown');
  picture('4-search-not-reachable');
} catch (err) {
  check(false, err.message);
  picture('failed');
  console.log(log.split('\n').filter((l) => /search/i.test(l)).slice(-5).join('\n'));
}
console.log(failed ? `${failed} failed` : `all good, pictures in ${shots}`);
await end(failed ? 1 : 0);
