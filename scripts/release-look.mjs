/**
 * One look through the built app before a release: everything new, a pass/fail line each, with pictures.
 *   npm run build && node scripts/release-look.mjs [shots dir] [part ...]
 * Linux only (xvfb, unshare). Parts run two at a time, each with a network of its own (nothing leaves the PC, and
 * each has its own port 5324), against made-up data. `wiki` is the exception: it reads the public website.
 *   ok    passed            FAIL  a fault            wait  not in this build yet (the reason says what is missing)
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '..');
const electron = createRequire(import.meta.url)('electron');
const out = path.resolve(process.argv[2] ?? 'release-look');
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (status, name, why = '') => console.log(`${status.padEnd(4)} ${name}${why ? `: ${String(why).replace(/\s+/g, ' ').slice(0, 600)}` : ''}`);
const check = (name, ok, why = '') => say(ok ? 'ok' : 'FAIL', name, ok ? '' : why);
/** Is it in the sources at all? What isn't yet is `wait`, not a fault. */
const has = (re, dirs = ['src', 'electron', 'shared']) => dirs.some((d) => fs.readdirSync(path.join(root, d), { recursive: true }).some((f) => /\.(ts|vue)$/.test(f) && re.test(fs.readFileSync(path.join(root, d, f), 'utf8'))));

// ---------------------------------------------------------------------------------------------- the runner
const PARTS = ['windows', 'main', 'telemetry', 'people', 'wiki', 'party', 'search'];
const part = process.env.LOOK_PART;
if (!part) {
  if (!fs.existsSync(path.join(root, 'dist/index.html'))) { console.error('No build: npm run build first'); process.exit(2); }
  execFileSync(path.join(root, 'node_modules/.bin/esbuild'), ['scripts/release-look/made-up.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', '--outfile=scripts/release-look/.out/made-up.mjs', '--log-level=warning'], { cwd: root });
  // game-party-check wants a packaged app: the build in this folder looks the same to it
  const exe = path.join(out, 'app.sh');
  fs.writeFileSync(exe, `#!/bin/sh\nexec "${electron}" "${root}" "$@"\n`, { mode: 0o755 });
  const xvfb = ['env', '-u', 'WAYLAND_DISPLAY', 'xvfb-run', '-a', '-s', '-screen 0 2560x1440x24', 'node'];
  // a network with no way out; the dummy card keeps the app from calling itself offline
  const cut = ['unshare', '-r', '-n', 'sh', '-c', 'ip link set lo up && ip link add d0 type dummy && ip addr add 10.9.9.9/24 dev d0 && ip link set d0 up && exec "$@"', 'sh'];
  const alone = [...cut, ...xvfb];
  // many real results for the dropdown: the public answer for a word that finds game things only, no people
  let answer = '';
  if (!process.argv.slice(3).length || process.argv.slice(3).includes('search')) {
    try {
      const found = await (await fetch('https://api.voidlog.gg/api/search/all?q=rifle', { headers: { 'user-agent': 'voidlog-check' } })).json();
      found.results = found.results.filter((r) => !/player|user|pilot|org/i.test(`${r.kind} ${r.group}`));
      answer = path.join(out, 'search-answer.json');
      fs.writeFileSync(answer, JSON.stringify(found));
    } catch { /* offline: the check's own few results */ }
  }
  const desktop = 'xfwm4 --compositor=off --sm-client-disable >/dev/null 2>&1 & sleep 3; exec node scripts/search-drop-check.mjs "$0"';
  const command = (p) =>
    p === 'search' ? { cmd: [...cut, 'env', '-u', 'WAYLAND_DISPLAY', 'xvfb-run', '-a', '-s', '-screen 0 1920x1080x24', 'dbus-launch', '--exit-with-session', 'sh', '-c', desktop, path.join(out, 'search')], env: answer ? { SEARCH_DROP_ANSWER: answer } : {} }
    : p === 'wiki' ? { cmd: [...xvfb, 'scripts/wiki-window-check.mjs', path.join(out, 'wiki')] }
    : p === 'party' ? { cmd: [...alone, 'scripts/game-party-check.mjs', exe, path.join(out, 'party')], env: { VARIANT: 'decline' } }
    : { cmd: [...alone, self, out], env: { LOOK_PART: p } };
  const wanted = process.argv.slice(3).length ? process.argv.slice(3) : PARTS;
  const t0 = Date.now();
  const results = [];
  const queue = [...wanted];
  const worker = async () => {
    for (let p; (p = queue.shift()); ) {
      const { cmd, env } = command(p);
      const child = spawn(cmd[0], cmd.slice(1), { cwd: root, env: { ...process.env, ...env }, detached: true });
      let log = '';
      for (const s of [child.stdout, child.stderr]) s.on('data', (d) => (log += d));
      const timer = setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ } }, 6 * 60_000);
      const code = await new Promise((r) => child.on('close', r));
      clearTimeout(timer);
      fs.writeFileSync(path.join(out, `${p}.log`), log);
      const lines = log.split('\n').filter((l) => /^(ok|FAIL|wait)\s/.test(l));
      if (code !== 0 && !lines.some((l) => l.startsWith('FAIL'))) lines.push(`FAIL the part "${p}" did not finish: see ${p}.log`);
      results.push(...lines.map((l) => `[${p}] ${l}`));
      console.log(lines.map((l) => `[${p}] ${l}`).join('\n'));
    }
  };
  await Promise.all([worker(), worker()]);
  const n = (k) => results.filter((l) => l.includes(`] ${k}`)).length;
  console.log(`\n${n('ok')} ok, ${n('FAIL')} FAIL, ${n('wait')} waiting, ${Math.round((Date.now() - t0) / 1000)} s; pictures in ${out}`);
  fs.writeFileSync(path.join(out, 'result.txt'), results.join('\n') + '\n');
  process.exit(n('FAIL') ? 1 : 0);
}

// ---------------------------------------------------------------------------------------------- one app
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-look-'));
const config = (more) => fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ guestModePreference: true, ...more }));
/** The website: a page with the parts the app must hide. */
const site = http.createServer((q, r) => r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>stand-in</title><body style="background:#0b0b0e;color:#ccc"><div id="__nuxt"><nav class="modern-navbar">site bar</nav><main>made-up page</main><footer class="vl-foot">site footer</footer><div class="copyright-notice-section">site copyright</div></div>')).listen(0, '127.0.0.1');
await new Promise((r) => site.once('listening', r));
let app, log, port;
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
async function start(env = {}) {
  log = '';
  app = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}`, VOIDLOG_TELEMETRY_ADDRESS: '127.0.0.1:9', ...env } });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
}
/** Quit as the system would; true if the app went by itself and nothing threw on the way. */
async function quit() {
  const gone = new Promise((r) => app.once('exit', () => r(true)));
  process.kill(app.pid, 'SIGTERM');
  const clean = await Promise.race([gone, sleep(10_000).then(() => false)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  fs.writeFileSync(path.join(out, `${part}-app.log`), log); // the app's own words, to tell a stand-in's fault from the app's
  await sleep(400);
  return clean && !/Uncaught Exception|Unhandled ?Rejection|Segmentation fault|render-process-gone/i.test(log);
}
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
async function cdp(target, method, params = {}) {
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 27 });
  await new Promise((r, no) => (ws.on('open', r), ws.on('error', no)));
  const answer = new Promise((r) => ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result); }));
  ws.send(JSON.stringify({ id: 1, method, params }));
  const result = await Promise.race([answer, sleep(15_000)]);
  ws.close();
  return result;
}
const find = (re) => until(`window ${re}`, async () => (await pages()).find((p) => re.test(p.url)));
const on = async (re, expression) => (await cdp(await find(re), 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
const shot = async (re, name) => {
  const data = (await cdp(await find(re), 'Page.captureScreenshot', { format: 'png' }))?.data;
  if (data) fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'));
};
const FEED = /dist\/index\.html/, BIG = /web-content\.html/, TELE = /telemetry\.html/;
process.on('uncaughtException', (e) => {
  say('FAIL', `the part "${part}" stopped`, e.message);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  process.exit(1);
});

// ---------------------------------------------------------------------------------------------- windows
async function windows() {
  // a window that is closed to the tray is still there, hidden: ask each one whether it can be seen
  const open = async () => {
    await sleep(4000);
    const seen = [];
    for (const p of await pages()) if ((await cdp(p, 'Runtime.evaluate', { expression: 'document.visibilityState', returnByValue: true }))?.result?.value === 'visible') seen.push(p.url);
    return { feed: seen.some((x) => FEED.test(x)), big: seen.some((x) => BIG.test(x) || TELE.test(x)) };
  };
  config({ telemetryEnabled: false });
  await start();
  await find(FEED);
  let w = await open();
  check('first start opens the feed and the big window', w.feed && w.big, JSON.stringify(w));
  await shot(FEED, 'start-feed');
  await on(FEED, 'window.close()');
  await sleep(1500);
  const places = () => JSON.parse(fs.readFileSync(path.join(profile, 'window-places.json'), 'utf8'));
  const closed = JSON.stringify(places());
  check('the app quits cleanly', await quit(), log.slice(-600));
  await start();
  await until('a window', async () => (await pages()).some((p) => BIG.test(p.url) || TELE.test(p.url)));
  w = await open();
  // a window closed to the tray still calls itself visible on a bare X server: the app's own line and its file decide
  const said = log.match(/Opening (both windows|the \w+ window)/)?.[1];
  check('the next start remembers the choice (the feed stays closed)', said === 'the big window' && !places().windows.feed.open && w.big, `the app said "${said}"; saved after closing: ${closed}`);
  await quit();
  // as an older version leaves it: a saved choice, but no mark that both were offered
  const file = path.join(profile, 'window-places.json');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  delete saved.bothOnce;
  fs.writeFileSync(file, JSON.stringify(saved));
  await start();
  await find(FEED).catch(() => {});
  w = await open();
  check('the first start after an update opens both again', w.feed && w.big, JSON.stringify(w));
  await quit();
}

// ---------------------------------------------------------------------------------------------- the big window
async function main() {
  config({ telemetryEnabled: false });
  await start();
  await on(FEED, `window.logMonitorApi.openEnhancedWebContentWindow('wiki')`);
  await find(BIG);
  await sleep(2500);
  const bar = await on(BIG, 'document.body.innerText');
  check('the menu says Wiki, not Stats', /\bwiki\b/i.test(bar) && !/\bstats\b/i.test(bar), bar.slice(0, 200));
  check('there is an ORG menu', /\bOrg\b/i.test(bar), bar.slice(0, 200));
  await shot(BIG, 'big-window');
  const inSite = await on(/^http:\/\/127\.0\.0\.1:\d+\/(?!.*\.html)/, `[...document.querySelectorAll('.vl-foot, .copyright-notice-section, .modern-navbar')].map((e) => getComputedStyle(e).display).join()`);
  check('no website footer or bar inside the app', inSite === 'none,none,none', String(inSite));
  await quit();
}

// ---------------------------------------------------------------------------------------------- telemetry
const SIZES = [[1280, 842], [1078, 645], [1078, 1225], [1366, 768], [1905, 644], [1913, 714], [1915, 588], [2117, 1387]];
const PEOPLE = ['Org', 'Party', 'Cams'];
/** What scrolls, what is cut off the figure, which panels speak of the landing gear. */
const LOOK = `(() => {
  const scrolls = (e) => /auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1 && e.clientHeight > 0;
  const name = (e) => e.closest('.tl-panel')?.getAttribute('aria-label') ?? '';
  const all = [...document.querySelectorAll('*')].filter(scrolls);
  const d = document.scrollingElement;
  const page = all.filter((e) => !e.closest('.tl-panel')).map((e) => e.className || e.tagName);
  if (d.scrollHeight > d.clientHeight + 1) page.push('document');
  const panels = [...new Set(all.map(name).filter((n) => n && n !== 'Timeline'))];
  const figs = [...document.querySelectorAll('.tl-panel canvas, .tl-panel [class*=fig] img, .tl-panel svg[class*=fig]')].filter((e) => e.getBoundingClientRect().height > 90);
  const cut = figs.filter((e) => { const a = e.getBoundingClientRect(), b = e.closest('.tl-panel').getBoundingClientRect(); return a.bottom > Math.min(b.bottom, innerHeight) + 1; }).length;
  const gear = [...document.querySelectorAll('.tl-panel')].filter((p) => /\\bgear\\s*(down|up)\\b|\\bgear (deployed|retracted)\\b|landing gear/i.test(p.innerText)).map((p) => p.getAttribute('aria-label'));
  return { page, panels, figs: figs.length, cut, gear, panelCount: document.querySelectorAll('.tl-panel').length, text: document.body.innerText };
})()`;
async function signedIn(env) {
  const { makeToken } = await import('./release-look/.out/made-up.mjs');
  await start(env);
  // A first start goes into guest mode by itself and clears all sign-ins while doing so (5 s on a slow PC):
  // a sign-in put in before that has finished is wiped again.
  await until('the app has finished starting as a guest', () => /Guest mode preference set/.test(log), 30_000).catch(() => {});
  await on(FEED, `window.logMonitorApi.authStoreTokens({ accessToken: '${makeToken('me', Date.now() + 86_400_000)}', refreshToken: 'r', user: { userId: 'me', username: 'Me_Test', roles: ['user'] } })`);
  await on(FEED, `window.logMonitorApi.openEnhancedWebContentWindow('telemetry')`);
  await until('the telemetry page', async () => {
    const t = (await pages()).find((p) => TELE.test(p.url) || BIG.test(p.url));
    return t && (await cdp(t, 'Runtime.evaluate', { expression: `document.querySelectorAll('[role=tab]').length`, returnByValue: true }))?.result?.value > 5;
  });
}
const PAGE = { re: TELE };
const tab = async (label) => {
  PAGE.re = (await pages()).some((p) => TELE.test(p.url)) ? TELE : BIG;
  return on(PAGE.re, `(() => { const b = [...document.querySelectorAll('[role=tab]')].find((x) => x.textContent.trim() === ${JSON.stringify(label)}); b?.click(); return !!b; })()`);
};
const size = async (w, h) => { await on(PAGE.re, `(window.resizeTo(${w}, ${h}), 1)`); await sleep(700); };
async function telemetry() {
  const made = await import('./release-look/.out/made-up.mjs');
  const { s } = await made.server();
  const g = made.game('127.0.0.1:5396');
  config({ telemetryEnabled: true });
  await signedIn({ VOIDLOG_TELEMETRY_ADDRESS: '127.0.0.1:5396' });
  const gearOutside = [];
  let gearInFlight = false;
  for (const view of ['Pilot', 'Crew', 'On foot', 'Minimal', 'Log', 'Org', 'Party']) {
    g.state.at = view === 'On foot' ? 'foot' : 'ship';
    if (!(await tab(view))) { check(`${view}: the tab is there`, false); continue; }
    await sleep(1800);
    const bad = [];
    let seen = 0;
    for (const [w, h] of SIZES) {
      await size(w, h);
      const r = await on(PAGE.re, LOOK);
      await shot(PAGE.re, `${view.replace(' ', '-')}-${w}x${h}`.toLowerCase());
      seen = Math.max(seen, r.panelCount + (PEOPLE.includes(view) && /test_/i.test(r.text) ? 1 : 0));
      // Org, Party and Cams with many people may scroll as a page
      if (r.page.length && !PEOPLE.includes(view)) bad.push(`${w}x${h} page scrolls (${r.page.join(' ')})`);
      if (r.panels.length) bad.push(`${w}x${h} scrolls inside ${r.panels.join(', ')}`);
      if (r.cut) bad.push(`${w}x${h} figure cut at the feet`);
      for (const p of r.gear) p === 'Flight' ? (gearInFlight = true) : gearOutside.push(`${view}: ${p}`);
    }
    check(`${view}: live data drawn`, seen > 0, 'no panels or people: nothing was checked at any size');
    check(`${view}: no page scrollbar, only the Timeline scrolls, feet whole (${SIZES.length} sizes)`, !bad.length, bad.join('; '));
  }
  check('landing gear shows in Flight', gearInFlight, 'the gear is down and Flight says nothing about it');
  check('landing gear shows nowhere else', !gearOutside.length, [...new Set(gearOutside)].join(', '));
  if (!has(/locked in the armistice zone/, ['shared'])) say('wait', 'armistice zone: the weapon light reads "Locked"', 'task 223 is not merged');
  else {
    g.state.at = 'ship';
    g.state.warning = g.state.armistice = true;
    await tab('Pilot');
    await size(1366, 768);
    await sleep(2500);
    const locked = await on(PAGE.re, `/locked in the armistice zone/i.test([...document.querySelectorAll('[title],[aria-label]')].map((e) => e.getAttribute('title') || e.getAttribute('aria-label')).join(' ')) || /\\bLocked\\b/i.test(document.body.innerText)`);
    check('armistice zone: the weapon light reads "Locked"', locked === true, 'no "Locked" on the Pilot page');
    await shot(PAGE.re, 'armistice-pilot');
  }
  check('the app quits cleanly', await quit(), log.slice(-600));
  g.stop();
  await s.stop();
}

// ---------------------------------------------------------------------------------------------- body cams
async function people() {
  const made = await import('./release-look/.out/made-up.mjs');
  const { s, cam } = await made.server();
  config({ telemetryEnabled: false });
  await signedIn({});
  // a picture the app can decode: drawn by the app itself
  cam.jpeg = Buffer.from((await on(FEED, `(() => { const c = document.createElement('canvas'); c.width = 320; c.height = 180; const g = c.getContext('2d'); g.fillStyle = '#c60'; g.fillRect(0, 0, 320, 180); return c.toDataURL('image/jpeg').split(',')[1]; })()`)), 'base64');
  await sleep(1500);
  await tab('Cams');
  await size(1366, 768);
  // Test_Dee's own cam box: the others have no camera and say "No signal" from the start
  const look = () => on(PAGE.re, `(() => { const whose = (c) => { for (let e = c; e; e = e.parentElement) { const m = e.textContent.match(/Test_\\w+/i); if (m) return m[0]; } return ''; }; const dee = [...document.querySelectorAll('.cam')].filter((c) => /test_dee/i.test(whose(c))); return { pictures: dee.filter((c) => [...c.querySelectorAll('canvas')].some((v) => v.getClientRects().length)).length, lost: dee.some((c) => c.querySelector('[aria-label="No signal"]')), height: Math.round(dee[0]?.getBoundingClientRect().height ?? 0), figures: document.querySelectorAll('.fig, [class*=figure]').length, names: /test_/i.test(document.body.innerText), hosts: [...new Set([...document.querySelectorAll('img')].map((i) => { try { return new URL(i.src).host; } catch { return ''; } }))] }; })()`);
  const first = await until('a body cam picture', async () => { const r = await look(); return r.pictures && r; }, 25_000).catch(look);
  check('Cams: people drawn', first.names, 'nobody on the page');
  check('Cams: a figure for people on foot', first.figures > 0, 'no figure');
  check('Cams: the body cam picture shows', first.pictures > 0, `asked: ${[...new Set(cam.asked)].join(' ')}`);
  await shot(PAGE.re, 'cams-picture');
  if (first.pictures) {
    cam.on = false;
    const t0 = Date.now();
    await sleep(6000);
    const held = await look();
    check('Cams: the picture is held when the next one does not come (6 s)', held.pictures > 0 && !held.lost, JSON.stringify(held));
    const lost = await until('NO SIGNAL', async () => { const r = await look(); return !r.pictures && r.lost && r; }, 90_000).catch(() => null);
    check('Cams: then NO SIGNAL', !!lost, 'the old picture stayed for 90 s');
    if (lost) say('ok', `Cams: NO SIGNAL came after ${Math.round((Date.now() - t0) / 1000)} s`);
    await shot(PAGE.re, 'cams-no-signal');
    if (lost) {
      // the empty box keeps the picture's size for 30 s, then the compact line
      const near = (a, b) => Math.abs(a - b) <= 2;
      await sleep(20_000);
      const still = await look();
      await sleep(15_000);
      const after = await look();
      check('Cams: the box keeps the picture size for 30 s, then closes up', near(still.height, first.height) && after.height < first.height - 8, `picture ${first.height} px, after 20 s without it ${still.height}, after 35 s ${after.height}`);
      await shot(PAGE.re, 'cams-compact');
    }
  }
  cam.on = true;
  const bad = [];
  for (const [w, h] of SIZES) {
    await size(w, h);
    const r = await on(PAGE.re, LOOK);
    await shot(PAGE.re, `cams-${w}x${h}`);
    // many people may scroll as a page
    if (r.panels.length) bad.push(`${w}x${h} scrolls inside ${r.panels.join(', ')}`);
    if (r.cut) bad.push(`${w}x${h} figure cut at the feet`);
  }
  check(`Cams: only the Timeline scrolls in a panel, feet whole (${SIZES.length} sizes)`, !bad.length, bad.join('; '));
  await size(1366, 768);
  // ship pictures: the Org board has an Origin M60
  await tab('Org');
  await sleep(4000);
  const org = await look();
  await shot(PAGE.re, 'org-m60');
  if (has(/fleetyards\.net/i, ['electron', 'shared', 'src'])) say('wait', 'the M60 picture comes from our own site', 'the build still names FleetYards (client #233 is not merged)');
  else check('the M60 picture comes from our own site', !org.hosts.some((h) => /fleetyards/i.test(h)), org.hosts.join(' '));
  check('the app quits cleanly', await quit(), log.slice(-600));
  await s.stop();
}

await { windows, main, telemetry, people }[part]();
site.close();
fs.rmSync(profile, { recursive: true, force: true });
process.exit(0);
