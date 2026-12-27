/**
 * Drives the built app (dist + dist-electron) on a throwaway profile against a fake game and a fake website,
 * and checks the main window: sections, slow and dead website, telemetry, pop-out. Linux, under Xvfb:
 *   xvfb-run -a -s "-screen 0 2560x1440x24" node scripts/telemetry-preview/app-check.mjs <outDir>
 * Never touches the real game port or voidlog.gg.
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

// --- fake website: an "app" with the same router hook as the real one ---------------------------------
let mode = 'ok';
const hits = [];
/** Everything a request says, to prove what it does not say. */
const raw = [];
const page = (p) => `<!doctype html><html><head><title>${p}</title></head><body style="margin:0;background:#20242c;color:#fff;font:20px sans-serif"><div class="modern-navbar" style="background:red;height:60px">SITE NAV</div><div id="__nuxt" style="padding:40px"><h1 id="h">${p}</h1><p>Fake website page</p></div>
<script>const r={push:async p=>{await new Promise(r=>setTimeout(r,400));history.pushState({},'',p);fetch('/asset.js');h.textContent=p}};document.querySelector('#__nuxt').__vue_app__={config:{globalProperties:{$router:r}}};window.got=[];window.voidlogMap?.onFrame(f=>got.push(f))</script></body></html>`;
const site = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  raw.push(`${req.url} ${JSON.stringify(req.headers)}`);
  if (p.includes('favicon') || p.includes('asset')) return res.writeHead(404).end();
  hits.push(p);
  if (mode === '503') return res.writeHead(503, { 'content-type': 'text/html' }).end('<h1>503 Service Temporarily Unavailable</h1>');
  setTimeout(() => res.writeHead(200, { 'content-type': 'text/html' }).end(page(p)), mode === 'slow' ? 10_000 : 50);
});
const startSite = (port = 0) => new Promise((r) => site.listen(port, '127.0.0.1', () => r(site.address().port)));
const stopSite = () => new Promise((r) => (site.close(r), site.closeAllConnections()));
const sitePort = await startSite();

// --- fake game ---------------------------------------------------------------------------------------
const gamePort = 20000 + Math.floor(Math.random() * 20000);
const esbuild = path.join(root, 'node_modules/.bin/esbuild');
const gameJs = path.join(root, 'test/telemetry/.out/fake-game.mjs');
execFileSync(esbuild, ['test/telemetry/fake-game.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${gameJs}`, '--log-level=warning'], { cwd: root });
const game = spawn(process.execPath, [gameJs, String(gamePort), 'session'], { stdio: 'ignore' });

// --- the app -------------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-check-'));
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: true, telemetryShare: false }));
const electron = createRequire(import.meta.url)('electron');
const appProc = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
  cwd: root,
  env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: `http://127.0.0.1:${sitePort}`, VOIDLOG_TELEMETRY_ADDRESS: `127.0.0.1:${gamePort}` },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
let port = 0;
for (const s of [appProc.stdout, appProc.stderr]) s.on('data', (d) => ((log += d), (port ||= Number(String(log).match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1] ?? 0))));
const done = async () => {
  fs.writeFileSync(path.join(out, 'app.log'), log);
  appProc.kill();
  game.kill();
  site.close();
  await sleep(800);
  appProc.kill('SIGKILL');
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
};
process.on('uncaughtException', (e) => (console.error(e), failed++, done()));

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
const find = (re) => until(`window ${re}`, async () => (await targets()).find((t) => re.test(t.url)), 45_000).then(connect);
const shot = (name) => execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-video_size', process.env.SCREEN ?? '2560x1440', '-i', process.env.DISPLAY, '-frames:v', '1', path.join(out, `${name}.png`)]);

await until('devtools port', () => port, 45_000);
const feed = await find(/dist\/index\.html/);
check('feed window has the Telemetry button', await until('button', () => feed.eval(`!!document.querySelector('.tb')`)));
check('its dot lights up with the game', await until('live', () => feed.eval(`document.querySelector('.tb').classList.contains('live')`)));

const t0 = Date.now();
await feed.eval(`document.querySelector('.tb').click()`);
const main = await find(/web-content\.html/);
await until('instruments', () => main.eval(`document.querySelectorAll('.tl-panel').length > 5`));
console.log(`     telemetry on screen ${Date.now() - t0} ms after the click (window creation included)`);
check('opened on Telemetry, website not contacted', hits.length === 0, hits.join());
check('no technical wording', !(await main.eval(`/WebContents|webview/i.test(document.body.innerText)`)));
await sleep(1500);
shot('telemetry');

const state = () => main.eval(`({ s: document.querySelector('.nav button.on')?.textContent, sk: !!document.querySelector('.sk'), err: document.querySelector('.state h1')?.textContent ?? '', slow: !!document.querySelector('.slow') })`);
const click = (label) => main.eval(`[...document.querySelectorAll('.nav button')].find(b=>b.textContent==='${label}').click()`);
const site1 = () => find(new RegExp(`127\\.0\\.0\\.1:${sitePort}`));

mode = 'slow';
await click('Leaderboard');
await sleep(400);
check('first load shows a skeleton', (await state()).sk);
shot('skeleton');
await until('slow note', async () => (await state()).slow, 12_000);
check('a slow website says so', true);
shot('slow');
await until('page', async () => !(await state()).sk, 15_000);
await sleep(400);
shot('website');
mode = 'ok';
const web = await site1();
check('site navigation bar hidden', await web.eval(`getComputedStyle(document.querySelector('.modern-navbar')).display === 'none'`));
const loads = hits.length;
await click('Events');
await sleep(120);
check('old page stays while the next one comes', (await web.eval(`h.textContent`)) === '/leaderboard' && !(await state()).sk);
await until('routed', async () => (await web.eval(`h.textContent`)) === '/events');
check('moved with the site router, no reload', hits.length === loads, hits.join());
check('tab follows', (await state()).s === 'Events');

await click('Telemetry');
await sleep(150);
check('back to Telemetry at once', await main.eval(`document.querySelector('.tl-panel')?.getClientRects().length > 0`));
await click('Events');
await sleep(150);
check('website kept alive behind it', hits.length === loads && !(await state()).sk);

// website goes away
await stopSite();
await web.eval(`setTimeout(()=>location.reload(),50)`).catch(() => {});
await until('error state', async () => (await state()).err);
check('a dead website: plain message with Retry', /not available|offline/i.test((await state()).err), (await state()).err);
await sleep(300);
shot('website-down');
await startSite(sitePort);
await main.eval(`document.querySelector('.go').click()`);
await until('recovered', async () => !(await state()).err && !(await state()).sk);
check('Retry brings it back', true);
mode = '503';
await (await site1()).eval(`setTimeout(()=>location.reload(),50)`).catch(() => {});
await until('503 state', async () => (await state()).err);
check('a 503 is not shown raw', /not available/i.test((await state()).err));
mode = 'ok';
await until('auto retry', async () => !(await state()).err, 30_000);
check('it recovers by itself', true);

// narrow: a side window
const wid = await main.eval(`window.innerWidth`);
check('window opens wide enough for the page', wid >= 1200, String(wid));

// CPU of the whole app over 10 s: page showing, then the window minimised to the feed
const ticks = () => {
  const all = fs.readdirSync('/proc').filter((d) => /^\d+$/.test(d)).flatMap((d) => { try { const f = fs.readFileSync(`/proc/${d}/stat`, 'utf8'); const p = f.slice(f.lastIndexOf(')') + 2).split(' '); return [{ pid: +d, ppid: +p[1], t: +p[11] + +p[12], cmd: fs.readFileSync(`/proc/${d}/cmdline`, 'utf8') }]; } catch { return []; } });
  const mine = new Set([appProc.pid]);
  for (let i = 0; i < 6; i++) for (const p of all) if (mine.has(p.ppid)) mine.add(p.pid);
  const kind = (p) => (p.pid === appProc.pid ? 'main' : (p.cmd.match(/--type=([\w-]+)/)?.[1] ?? 'other'));
  return all.filter((p) => mine.has(p.pid)).reduce((m, p) => ((m[kind(p)] = (m[kind(p)] ?? 0) + p.t), m), {});
};
const cpu = async (label) => {
  const a = ticks();
  await sleep(10_000);
  const b = ticks();
  console.log(`     CPU, % of one core, ${label}: ${Object.keys(b).map((k) => `${k} ${((b[k] - (a[k] ?? 0)) / 10).toFixed(1)}`).join(', ')}`);
};
await click('Telemetry');
await sleep(1500);
await cpu('Telemetry on screen');
await click('Events');
await sleep(1500);
await cpu('another section on screen');

// search with nothing behind it: an honest message, no invented results
await main.eval(`(() => { const i = document.querySelector('.find input'); i.value = 'pilot'; i.dispatchEvent(new Event('input')); })()`);
await until('search answer', () => main.eval(`document.querySelector('.sr .msg b')?.textContent`));
check('search says when it cannot answer', /not answering/.test(await main.eval(`document.querySelector('.sr .msg b').textContent`)));
await sleep(200);
shot('search');
// opening a section from the feed closes the search
await feed.eval(`document.querySelector('.tb').click()`);
await sleep(300);
check('opening a section elsewhere closes the search', !(await main.eval(`!!document.querySelector('.sr')`)) && (await state()).s === 'Telemetry');

// a place on the map, also while the map is already open
await main.eval(`window.voidlogMainView.open('map', '/map?location=Stanton4')`);
const at = async (p) => until(p, async () => (await (await site1()).eval(`location.pathname + location.search.replace(/[?&](source|embedded|auth)=[^&]*/g, '')`)) === p, 6000).then(() => true, () => false);
check('opens the map at a place', await at('/map?location=Stanton4'));
await main.eval(`window.voidlogMainView.open('map', '/map?location=RR_MIC_L1')`);
check('and moves to another while open', await at('/map?location=RR_MIC_L1'));
check('not outside the site', (await main.eval(`window.voidlogMainView.open(null, '//example.com/x')`)) === false);

// another player opened from the feed must not come back later
await feed.eval(`window.voidlogTelemetry.open({ userId: 'u9', org: 'AAA', username: 'TestPilot' })`);
await until('player', () => main.eval(`/TestPilot/.test(document.querySelector('.tlp .id')?.innerText ?? '')`), 6000);
await main.call('Page.reload');
await sleep(2500);
check('after a reload it is your own telemetry again', !(await main.eval(`/TestPilot/.test(document.querySelector('.tlp')?.innerText ?? '')`)));

// signing in and out: nothing of the old account stays in the website view
const signIn = (id) => feed.eval(`window.logMonitorApi.authStoreTokens({ accessToken: 'tok-${id}', refreshToken: 'ref-${id}', user: { userId: '${id}', username: 'Pilot${id}', roles: ['user'] } })`);
await signIn('A');
await click('Profile');
check('profile of the signed-in player', await at('/user/PilotA'));
await (await site1()).eval(`localStorage.setItem('left-behind', 'A')`);
await signIn('B');
check('another account: its own profile', await at('/user/PilotB'));
check('nothing stored by the first account is left', (await (await site1()).eval(`localStorage.getItem('left-behind') + (document.cookie.includes('tok-A') ? 'cookie' : '')`)) === 'null');
await feed.eval(`window.logMonitorApi.authLogout()`);
await sleep(1500);
check('signed out: no sign-in left in the view', !/tok-/.test(await (await site1()).eval(`document.cookie`)), await (await site1()).eval(`document.cookie + location.href`));

// a place from your own telemetry: shown on the map, in no request and in no file
raw.length = 0;
const places = path.join(profile, 'window-places.json');
check('an unknown place is refused', (await main.eval(`window.voidlogTelemetry.openPlace('123456')`)) === false);
for (const [id, when] of [['Stanton4_NewBabbage', 'map not loaded yet'], ['RR_MIC_L1', 'map open']]) {
  await click('Telemetry');
  await main.eval(`window.voidlogTelemetry.openPlace('${id}')`);
  const there = await until('place', async () => { const u = await (await site1()).eval(`location.pathname + location.search`); return u.startsWith('/map') && u.includes('location=') && u; }, 12_000).catch(() => '');
  check(`your place opens on the map (${when})`, there.includes('location='), there);
  await sleep(900);
}
const onMap = await site1();
await onMap.eval(`got.length = 0`);
const mine = await until('own position', () => onMap.eval(`got.length && got.at(-1)`), 8000).catch(() => null);
check('the Map page gets your own position', mine?.v === 1 && mine.place.length > 0 && !!mine.quantum?.state, JSON.stringify(mine));
check('and nothing else about you', Object.keys(mine ?? {}).sort().join() === 'at,place,quantum,v' && Object.keys(mine.quantum).every((k) => ['state', 'destination', 'etaSeconds', 'remainingM'].includes(k)), JSON.stringify(mine));
check('a frame inside the page has no way to ask', (await onMap.eval(`new Promise(r => { const f = document.createElement('iframe'); f.onload = () => r(String(f.contentWindow.voidlogMap) + (f.contentWindow.got?.length ?? 0)); f.src = '/map'; document.body.append(f); })`)) === 'undefined0');
/** How many frames the page gets in 6.5 s: a still player is reported every 5. */
const count = async () => { await onMap.eval(`got.length = 0`); await sleep(6500); return onMap.eval(`got.length`); };
check('another page of the site gets none', (await onMap.eval(`history.pushState({}, '', '/events')`), await sleep(200), await count()) === 0);
check('nor one whose address only looks like it', (await onMap.eval(`history.pushState({}, '', '/map/x?/map')`), await sleep(200), await count()) === 0);
await onMap.eval(`history.pushState({}, '', '/map')`);
check('back on the map they come again', (await sleep(200), await count()) > 0);
await click('Telemetry');
check('none while the map is not on screen', (await sleep(200), await count()) === 0);
check('the requests do not name it', raw.length > 1 && !raw.some((r) => /location=|babbage|mic[-_]l1/i.test(r)), raw.find((r) => /location=|babbage|mic[-_]l1/i.test(r)));
check('nor does a file', !/location=|babbage|mic[-_]l1/i.test(fs.readdirSync(profile).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(profile, f), 'utf8')).join()) && fs.existsSync(places));

// pop-out
await click('Telemetry');
await main.eval(`document.querySelector('.tlp .ib').click()`);
const pop = await find(/telemetry\.html/);
await until('pop-out instruments', () => pop.eval(`document.querySelectorAll('.tl-panel').length > 5`));
check('pop-out window shows live instruments', true);
await sleep(1200);
shot('popout');
check('layout file remembers nothing private', !/TestPilot|passphrase/i.test(fs.readdirSync(profile).filter((f) => f.endsWith('.json')).map((f) => fs.readFileSync(path.join(profile, f), 'utf8')).join()));
await done();
