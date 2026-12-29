/**
 * Minimise, maximise / restore and close in every window of the built app, the way the operating system delivers
 * a click. Where a window's drag area (-webkit-app-region: drag) covers a button, the system takes the click as
 * one on the title bar and the page never hears of it. sendInputEvent and DOM clicks skip that step, so they
 * cannot find it. Also: the bar still drags the window, and a double click on it still maximises.
 *
 *   npm run build
 *   xvfb-run -a -s "-screen 0 2560x1440x24" sh -c 'xfwm4 --compositor=off & sleep 3; node scripts/window-buttons-check.mjs'
 *   node scripts/window-buttons-check.mjs --scale=1.25        (default: 1, 1.25 and 1.5, one app start each;
 *                                                             also good: --scale=1,1.25,1.5,1.75,2)
 *
 * Linux: real pointer input (x11-pointer.py), only on a virtual display. Windows: asks each window what is at a
 * point (WM_NCHITTEST, the question Windows asks before every click): HTCLIENT on a button, HTCAPTION on the bar,
 * HTRIGHT just past the right side of a window that can be resized; the mouse is not touched. Own profile, signed out, a stand-in website on this PC.
 *
 * In every window the close button must sit in the top right corner. The feed's header is also measured signed out and
 * signed in (made-up accounts, answered by the main process) at each of the widths below: the picture square at 42 px,
 * nothing under the window buttons. The feed's clicks are then made signed in with a long name and a picture avatar,
 * and a click on the upper part of the avatar (beside and under the drag strip) must open the menu.
 *   --width=420   click every window at this width (default: up to 1100)
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const win32 = process.platform === 'win32';
if (process.platform === 'linux' && !/^:(9\d|[1-9]\d\d)/.test(process.env.DISPLAY ?? '')) {
  console.error('This moves the mouse: run it on a virtual display (xvfb-run), see the top of this file.');
  process.exit(2);
}
const arg = process.argv.find((a) => a.startsWith('--scale='))?.slice(8);
const scales = arg ? arg.split(',').map(Number) : [1, 1.25, 1.5];
const width = Number(process.argv.find((a) => a.startsWith('--width='))?.slice(8)) || 1100;
const HEADER_WIDTHS = [420, 600, 1000];
const long = 'AVeryLongPlayerName_WithNoEndToIt_1234';
/** Who the header shows: null is a guest. */
// A wide picture: it has to be cut to the square, not stretch it.
const picture = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><rect width="120" height="40" fill="#c33"/></svg>')}`;
const PEOPLE = [['guest', null], ['with a role', { username: 'SamplePilot', roles: ['admin'] }], ['no role', { username: 'SamplePilot', roles: ['user'] }], ['long name, no role', { username: long, roles: ['user'] }], ['long name with a role', { username: long, roles: ['moderator'] }], ['picture avatar, long name with a role', { username: long, roles: ['admin'], avatar: picture }]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 40_000) => {
  let last = '';
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve().then(fn).catch((err) => void (last = `: ${err?.message ?? err}`));
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}${last}`);
  }
};
const site = http.createServer((_q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>stand-in</title><div id="__nuxt">map</div>')).listen(0, '127.0.0.1');
await new Promise((r) => site.once('listening', r));

/** A helper process that answers one line per line. */
function helper(cmd, args) {
  const p = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  let buf = '';
  p.stdout.on('data', (d) => { buf += d; for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) waiting.shift()?.(buf.slice(0, i).trim()); });
  p.on('exit', () => waiting.splice(0).forEach((r) => r('gone')));
  return { ask: (line) => new Promise((r) => (waiting.push(r), p.stdin.write(`${line}\n`))), stop: () => p.kill() };
}
const PS = `
Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class N {
  [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr c);
  [StructLayout(LayoutKind.Sequential)] public struct P { public int x; public int y; }
  [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr h, ref P p); }'
[void][N]::SetProcessDpiAwarenessContext([IntPtr](-4))
while ($null -ne ($l = [Console]::In.ReadLine())) { $p = $l.Split(' '); if ($p[0] -eq 'origin') { $o = New-Object N+P; [void][N]::ClientToScreen([IntPtr][long]$p[1], [ref]$o); [Console]::Out.WriteLine("$($o.x) $($o.y)"); [Console]::Out.Flush(); continue }; $xy = (([int]$p[2] -band 0xffff) -shl 16) -bor ([int]$p[1] -band 0xffff); [Console]::Out.WriteLine([N]::SendMessage([IntPtr][long]$p[0], 0x84, [IntPtr]::Zero, [IntPtr]$xy).ToInt64()); [Console]::Out.Flush() }`;
const device = win32 ? helper('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(PS, 'utf16le').toString('base64')]) : helper('python3', [path.join(root, 'scripts/x11-pointer.py')]);
const move = (x, y) => device.ask(`move ${Math.round(x)} ${Math.round(y)}`);
const click = async (x, y, times = 1) => {
  await move(x, y);
  await sleep(60);
  for (let i = 0; i < times; i++) { await device.ask('down'); await sleep(30); await device.ask('up'); await sleep(50); }
};
const HIT = { 1: 'HTCLIENT', 2: 'HTCAPTION', 11: 'HTRIGHT' };

/** Each window: how to open it, and a free spot of its bar (from the left, from the top, in page pixels). */
const FEED = 'dist/index.html', MAIN = 'web-content.html';
const WINDOWS = [
  { name: 'Settings', url: 'settings.html', from: FEED, open: `void window.logMonitorApi.openSettingsWindow()`, bar: [8, 28] },
  { name: 'Event details', url: 'event-details.html', from: FEED, open: `void window.logMonitorApi.openEventDetailsWindow({ id: 'check-1', timestamp: new Date().toISOString(), killers: ['TestPilot'], victims: ['Collision'], deathType: 'Collision', eventType: 'player_death', eventDescription: 'Test', isPlayerInvolved: true, location: 'Stanton' })`, bar: [400, 28] },
  { name: 'Map pop-out', url: 'map-window.html', from: MAIN, open: `void window.logMonitorApi.invoke('map-window:open')`, bar: [400, 28] },
  { name: 'Telemetry pop-out', url: 'telemetry.html', from: MAIN, open: `void window.voidlogTelemetry.popout()`, bar: [400, 30] },
  { name: 'Main (website)', url: MAIN, from: FEED, open: `void window.voidlogTelemetry.open(null)`, then: `void window.voidlogMainView.open('map')`, bar: [12, 28] },
  { name: 'Login', url: 'login.html', from: FEED, open: `void window.logMonitorApi.authShowLogin()`, bar: [120, 12] },
  { name: 'Feed', url: FEED, from: null, bar: [250, 76] }, // under the avatar button, which is not for dragging
];

const results = [];
async function run(scale) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-buttons-'));
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false }));
  fs.writeFileSync(path.join(dir, 'window-places.json'), JSON.stringify({ version: 1, restore: false, windows: {} }));
  let log = '';
  const app = spawn(createRequire(import.meta.url)('electron'), ['--inspect=0', '.', '--no-sandbox', '--disable-gpu', `--force-device-scale-factor=${scale}`, `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}` }, stdio: ['ignore', 'pipe', 'pipe'], detached: !win32 });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  const stop = async () => {
    try { if (win32) app.kill(); else process.kill(-app.pid, 'SIGKILL'); } catch {}
    await sleep(800);
    try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch {}
  };
  try {
    const ws = new WebSocket(await until('main inspector', () => log.match(/Debugger listening on (ws:\S+)/)?.[1]));
    await new Promise((r) => ws.on('open', r));
    let id = 0;
    const waiting = new Map();
    ws.on('message', (m) => { const d = JSON.parse(m); waiting.get(d.id)?.(d.result); waiting.delete(d.id); });
    const main = async (expression) => {
      const r = await new Promise((done) => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true, awaitPromise: true } })); });
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'main process error');
      return r?.result?.value;
    };
    // Nothing is asked of the main process until the app has its first page: a look-up of 'electron' made while
    // the app is still loading can get the wrong thing, and one run had the app itself fail to start after it.
    const pages = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
    await until('first page', async () => (await fetch(`http://127.0.0.1:${pages}/json`).then((r) => r.json())).some((t) => t.type === 'page' && t.url.includes(FEED)));
    // The electron module, without the inspector's own `require`: that one is not always defined (CI, 0.3.26 and
    // 0.3.27: "ReferenceError: require is not defined" for a whole app start). Asked very early, before Electron
    // answers for 'electron' itself, a require made from node:module finds the npm package instead, which is the
    // path of the binary, a string. So only the real module is kept, and each try asks from a new folder name:
    // Node remembers what a folder resolved to.
    const E = `(globalThis.__vlElectron ?? ((m) => (typeof m?.BrowserWindow?.getAllWindows === 'function' ? (globalThis.__vlElectron = m) : m))(process.getBuiltinModule('node:module').createRequire(process.execPath + '.' + Math.random() + '/x.js')('electron')))`;
    await until('electron module', () => main(`typeof ${E}.BrowserWindow?.getAllWindows === 'function'`));
    const W = (url) => `${E}.BrowserWindow.getAllWindows().find((w) => w.webContents.getURL().includes(${JSON.stringify(url)}))`;
    const page = (url, js) => main(`${W(url)}.webContents.executeJavaScript(${JSON.stringify(js)}, true)`);
    const state = (url) => main(`(() => { const w = ${W(url)}; if (!w) return { gone: true, closes: globalThis.__closes ?? 0 }; return { b: w.getContentBounds(), min: w.isMinimized(), max: w.isMaximized(), visible: w.isVisible(), resizable: w.isResizable(), closes: globalThis.__closes ?? 0, hwnd: process.platform === 'win32' ? String(w.getNativeWindowHandle().readBigInt64LE()) : '' }; })()`);
    const settled = async (url, want) => { for (let i = 0; i < 25; i++) { const s = await state(url); if (want(s)) return true; await sleep(100); } return false; };
    await until('feed', () => main(`!!${W(FEED)}?.isVisible()`));
    await sleep(3000);
    await main(`${W(FEED)}.webContents.closeDevTools()`);

    const openWindow = async (w) => {
      if (w.from && !(await main(`!!${W(w.url)}`))) {
        if (w.from === MAIN) await openWindow(WINDOWS.find((x) => x.url === MAIN));
        await page(w.from, w.open);
      }
      await until(w.name, () => main(`!!${W(w.url)}?.isVisible()`));
      await until(`${w.name}: window buttons`, () => page(w.url, `!!document.querySelector('.cet-window-controls .cet-control-close')`));
      if (w.then) await page(w.url, w.then);
      await sleep(1500);
    };

    /** The header's avatar and buttons, for each person at each width. Says what is wrong, or 'pass'. */
    const header = async () => {
      const wrong = [];
      for (const [who, person] of PEOPLE) {
        if (person) {
          await main(`(() => { const { ipcMain } = ${E}; const answer = (c, v) => { ipcMain.removeHandler(c); ipcMain.handle(c, () => v); };
            answer('auth:getStatus', ${JSON.stringify({ isAuthenticated: true, username: person.username, userId: 'check' })});
            answer('get-profile', ${JSON.stringify({ rsiHandle: person.username, rsiMoniker: null, avatar: '', ...person })}); })()`);
          await main(`${W(FEED)}.webContents.reload()`);
          await sleep(500);
          await until(`header: ${who}`, () => page(FEED, `!!document.querySelector('.cet-control-close') && document.querySelector('.avatar-button')?.textContent.includes(${JSON.stringify(person.username)}) && (${!person.avatar} || document.querySelector('.avatar-button .el-avatar img')?.complete)`));
        }
        for (const wide of HEADER_WIDTHS) {
          await main(`${W(FEED)}.setBounds({ x: 60, y: 60, width: ${wide}, height: 640 })`);
          await sleep(500);
          const m = await page(FEED, `(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const a = r('.avatar-button .el-avatar'), c = r('.cet-control-close'), n = r('.cet-control-minimize');
            const i = document.querySelector('.avatar-button .el-avatar img')?.getBoundingClientRect();
            return { iw: i?.width, ih: i?.height, aw: a.width, ah: a.height, right: innerWidth - c.right, top: c.top, tall: c.height, under: r('.avatar-button .chevron-icon').right - n.left }; })()`);
          const bad = [];
          if (Math.abs(m.aw - 42) > 0.5 || Math.abs(m.ah - 42) > 0.5) bad.push(`avatar ${Math.round(m.aw)}x${Math.round(m.ah)}`);
          if (person?.avatar && !(Math.abs(m.iw - m.ih) <= 0.5 && m.iw > 36)) bad.push(`picture ${Math.round(m.iw)}x${Math.round(m.ih)}`);
          if (Math.abs(m.right) > 1 || Math.abs(m.top) > 1 || m.tall > 40) bad.push(`close ${Math.round(m.right)} px from the right, ${Math.round(m.top)} from the top, ${Math.round(m.tall)} high`);
          if (m.under > 0) bad.push('name under the window buttons');
          if (bad.length) wrong.push(`${who} at ${wide}: ${bad.join(', ')}`);
        }
      }
      return wrong.length ? `FAIL ${wrong.join('; ')}` : 'pass';
    };

    for (const w of WINDOWS) {
      const row = { scale, window: w.name };
      results.push(row);
      try {
        await openWindow(w);
        if (w.url === FEED) row.header = await header();
        // Alone on top at a known place.
        await main(`(() => { const { BrowserWindow } = ${E}; const w = ${W(w.url)}; w.webContents.closeDevTools(); for (const o of BrowserWindow.getAllWindows()) if (o !== w) o.setAlwaysOnTop(false); w.setAlwaysOnTop(true); w.setBounds({ x: 60, y: 60, width: Math.min(${width}, w.getBounds().width), height: 640 }); w.moveTop(); w.focus(); })()`);
        await sleep(700);
        // A narrow window has its buttons or a control where the wide one has free bar: then the first free spot.
        const bar = await page(w.url, `(() => { const [x, y] = ${JSON.stringify(w.bar)};
          const free = (px) => { if (px >= innerWidth - 142) return false; for (let e = document.elementFromPoint(px, y); e; e = e.parentElement) if (e.matches('button, a, input, select, [role=button]') || getComputedStyle(e).getPropertyValue('-webkit-app-region') === 'no-drag') return false; return true; };
          return [[x, 8, 130, 160, 200, 240, 270, 300].find(free) ?? x, y]; })()`);
        row.bar = bar.join(',');
        const avatar = async () => {
          const r = await page(FEED, `(() => { const r = document.querySelector('.avatar-button .el-avatar').getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; })()`);
          // 2 px under the avatar's and the button's upper edge: the drag strip reaches down to 25 px.
          const spots = [[r.x + r.w / 2, r.y + 2], [r.x + r.w / 2, 12], [r.x + r.w + 40, 12]];
          const open = () => page(FEED, `document.querySelector('.avatar-button').getAttribute('aria-expanded') === 'true'`);
          let ok = 0;
          for (const spot of spots) {
            const [x, y, h] = await at(...spot);
            if (win32) { if ((await device.ask(`${h} ${Math.round(x)} ${Math.round(y)}`)) === '1') ok++; continue; }
            await click(x, y);
            await sleep(500);
            if (await open()) { ok++; await page(FEED, `void document.querySelector('.avatar-button').click()`); await sleep(500); }
          }
          return ok === spots.length ? 'pass' : `FAIL ${ok}/${spots.length} points of its upper part open the menu`;
        };
        const rects = await page(w.url, `Object.fromEntries(['minimize', 'maximize', 'close'].map((k) => { const r = document.querySelector('.cet-control-' + k).getBoundingClientRect(); return [k, { x: r.x, y: r.y, w: r.width, h: r.height }]; }))`);
        // A point of the page, in screen pixels. Windows: from where the window really stands, asked of Windows itself.
        // Electron's dipToScreenPoint is wrong under a forced scale with several monitors: it takes a point further right
        // than a fraction of the first monitor for one on the next, and "Close" then answers as the window's edge.
        const at = async (x, y) => {
          const s = await state(w.url);
          if (!win32) return [(s.b.x + x) * scale, (s.b.y + y) * scale, s.hwnd];
          const [ox, oy] = (await device.ask(`origin ${s.hwnd}`)).split(' ').map(Number);
          return [ox + x * scale, oy + y * scale, s.hwnd];
        };
        row.corner = await page(w.url, `(() => { const c = document.querySelector('.cet-control-close').getBoundingClientRect(); return Math.abs(innerWidth - c.right) <= 1 && Math.abs(c.top) <= 1 ? 'pass' : 'FAIL ' + Math.round(innerWidth - c.right) + ' px from the right, ' + Math.round(c.top) + ' from the top'; })()`);
        if (w.url === FEED) row.avatar = await avatar();
        // Centre, and 8 px in from each edge (the outer 5 px of a window resize it).
        const points = (r) => [[0.5, 0.5], [0.5, 0], [0.5, 1], [0, 0.5], [1, 0.5]].map(([fx, fy]) => [r.x + 8 + (r.w - 16) * fx, r.y + 8 + (r.h - 16) * fy]);

        if (win32) {
          for (const [k, r] of Object.entries(rects)) {
            const hits = [];
            for (const p of points(r)) { const [x, y, h] = await at(...p); hits.push(await device.ask(`${h} ${Math.round(x)} ${Math.round(y)}`)); }
            row[k] = hits.every((h) => h === '1') ? 'pass' : `FAIL ${HIT[hits[0]] ?? hits[0]} at its centre, ${hits.filter((h) => h === '1').length}/5 points`;
          }
          const [x, y, h] = await at(...bar);
          const hit = await device.ask(`${h} ${Math.round(x)} ${Math.round(y)}`);
          row.drag = hit === '2' ? 'pass' : `FAIL ${HIT[hit] ?? hit}`;
          // Just past the right side, half way down, is the frame that resizes: the window can still be pulled wider.
          const { b, resizable } = await state(w.url);
          if (!resizable) row.edge = 'pass';
          else {
            const [ex, ey] = await at(b.width + 4 / scale, b.height / 2);
            const edge = await device.ask(`${h} ${Math.floor(ex)} ${Math.round(ey)}`);
            row.edge = edge === '11' ? 'pass' : `FAIL ${HIT[edge] ?? edge}`;
          }
        } else {
          // 1. Does each point of each button reach the page? The page only notes these clicks, nothing happens yet.
          await page(w.url, `(() => { window.__hits = []; window.__note = (e) => { const b = e.target.closest?.('.cet-control-icon'); window.__hits.push(b ? b.className : ''); e.stopImmediatePropagation(); e.preventDefault(); }; window.addEventListener('click', window.__note, true); })()`);
          const reach = {};
          for (const [k, r] of Object.entries(rects)) {
            reach[k] = 0;
            for (const p of points(r)) {
              await page(w.url, `void (window.__hits = [])`);
              const [x, y] = await at(...p);
              await click(x, y);
              await sleep(120);
              if ((await page(w.url, `window.__hits`)).some((c) => c.includes(`cet-control-${k}`))) reach[k]++;
            }
          }
          await page(w.url, `void window.removeEventListener('click', window.__note, true)`);
          const press = async (k) => { const r = (await page(w.url, `(() => { const r = document.querySelector('.cet-control-${k}').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`)); await sleep(600); const [x, y] = await at(r.x, r.y); await click(x, y); };
          const verdict = (k, did) => (did && reach[k] === 5 ? 'pass' : `FAIL ${did ? 'works' : 'does nothing'}, ${reach[k]}/5 points`);
          // 2. And do they do their work?
          await press('maximize');
          const up = await settled(w.url, (s) => s.max);
          let down = false;
          if (up) { await sleep(500); await press('maximize'); down = await settled(w.url, (s) => !s.max); }
          row.maximize = up && !down ? 'FAIL does not restore' : verdict('maximize', up && down);
          await sleep(500);
          await press('minimize');
          row.minimize = verdict('minimize', await settled(w.url, (s) => s.min || s.visible === false));
          await main(`(() => { const w = ${W(w.url)}; w.restore(); w.show(); w.setAlwaysOnTop(true); w.moveTop(); w.focus(); })()`);
          await settled(w.url, (s) => !s.min && s.visible);
          await sleep(700);
          // 3. The bar: drag, double click.
          const before = (await state(w.url)).b;
          const [bx, by] = await at(...bar);
          await move(bx, by);
          await device.ask('down');
          for (let i = 1; i <= 8; i++) { await move(bx + i * 10, by + i * 8); await sleep(40); }
          await device.ask('up');
          row.drag = (await settled(w.url, (s) => Math.abs(s.b.x - before.x) > 20)) ? 'pass' : 'FAIL does not move';
          await sleep(900);
          await click(...(await at(...bar)).slice(0, 2), 2);
          const big = await settled(w.url, (s) => s.max);
          await sleep(900);
          if (big) await click(...(await at(...bar)).slice(0, 2), 2);
          row.double = big ? ((await settled(w.url, (s) => !s.max)) ? 'pass' : 'FAIL does not restore') : 'FAIL does not maximise';
          await sleep(600);
          // 4. Close, last. The feed may go to the tray instead: what counts is that it was asked to close.
          await main(`(() => { globalThis.__closes = 0; ${W(w.url)}.once('close', () => globalThis.__closes++); })()`);
          await press('close');
          row.close = verdict('close', await settled(w.url, (s) => s.gone || s.closes > 0).catch(() => true));
        }
      } catch (err) {
        row.error = String(err?.message ?? err);
      }
      // Out of the way for the next one (the main window is needed to open the pop-outs).
      if (w.url !== FEED && w.url !== MAIN) await main(`${W(w.url)}?.destroy()`).catch(() => {});
      else if (w.url === MAIN) await main(`${W(w.url)}?.close()`).catch(() => {});
      await sleep(500);
    }
    ws.close();
  } catch (err) {
    console.error(err, log.slice(-1500));
    results.push({ scale, window: '(app)', error: String(err) });
  } finally {
    await stop();
  }
}

for (const s of scales) await run(s);
device.stop();
site.close();
const cols = ['corner', 'minimize', 'maximize', 'close', 'drag', win32 ? 'edge' : 'double'];
console.log(`| scale | window | ${cols.map((c) => (c === 'double' ? 'double click' : c)).join(' | ')} |\n|${'---|'.repeat(cols.length + 2)}`);
for (const r of results) console.log(`| ${r.scale * 100} % | ${r.window} | ${cols.map((c) => r[c] ?? (r.error ? `ERROR ${r.error}` : '-')).join(' | ')} |`);
for (const r of results) if (r.header) console.log(`feed header at ${r.scale * 100} %: ${r.header}; click on the avatar's upper part: ${r.avatar ?? 'not reached'}`);
const bad = results.filter((r) => r.error || cols.some((c) => r[c] !== 'pass') || (r.header !== undefined && (r.header !== 'pass' || r.avatar !== 'pass'))).length;
console.log(bad ? `# fail: ${bad} of ${results.length} windows` : `# pass: ${results.length} windows`);
process.exit(bad ? 1 : 0);
