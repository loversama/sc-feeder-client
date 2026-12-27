/**
 * The What's new page in the built app: by itself once after an update, not again, not on a new PC, not while the
 * game runs, and from the settings at any time.
 *   npm run build && xvfb-run -a -s "-screen 0 1920x1200x24" node scripts/whats-new-check.mjs [version] [picture folder]
 * The app is started from a folder that differs only in the version, so a version can be tried before its release.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const version = process.argv[2] ?? '0.5.0-alpha';
const out = process.argv[3];
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-news-'));
const appDir = path.join(tmp, 'app');
fs.mkdirSync(appDir);
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({ ...JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')), version }));
// Copies, not links: the app only answers pages from its own folder.
for (const d of ['dist', 'dist-electron']) fs.cpSync(path.join(root, d), path.join(appDir, d), { recursive: true });
fs.symlinkSync(fs.realpathSync(path.join(root, 'node_modules')), path.join(appDir, 'node_modules'));
const log = path.join(tmp, 'LIVE', 'Game.log');
fs.mkdirSync(path.dirname(log));
fs.writeFileSync(log, '');
const gameWrites = (now) => fs.utimesSync(log, new Date(), new Date(Date.now() - (now ? 0 : 3_600_000)));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let app;
let text = '';
const stop = async () => {
  if (!app) return;
  const gone = new Promise((r) => app.once('exit', r));
  try { process.kill(-app.pid, 'SIGTERM'); } catch {}
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  app = null;
};
async function until(what, fn, ms = 40_000) {
  for (const end = Date.now() + ms; ; await sleep(250)) {
    const v = await Promise.resolve().then(fn).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
}
let port;
async function start(profile) {
  text = '';
  // On Linux only under this limit: a crashing process of the app otherwise leaves a file of up to 1 GB each time.
  // Exactly 1, because 0 is ignored where the system hands crashes to a program (WSL does).
  const electron = createRequire(import.meta.url)('electron');
  const [command, first] = process.platform === 'linux' ? ['prlimit', ['--core=1:1', electron]] : [electron, []];
  app = spawn(command, [...first, appDir, '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], { cwd: appDir, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (text += d));
  port = await until('devtools', () => text.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
}
async function cdp(page, method, params) {
  const t = await until(page, async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page' && p.url.includes(page)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  const answer = new Promise((r) => ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result); }));
  ws.send(JSON.stringify({ id: 1, method, params }));
  try { return await answer; } finally { ws.close(); }
}
const run = async (page, expression) => (await cdp(page, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
const BIG = 'web-content.html';
const news = () => run(BIG, `!!document.querySelector('[data-test="whats-new"]')`);
const upAndQuiet = async () => {
  await until('the big window', () => run(BIG, `!!document.querySelector('.mw-bar') && document.visibilityState === 'visible'`));
  await sleep(6000); // longer than the look for the game
};
const shoot = async (page, name) => {
  if (!out) return;
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, name), Buffer.from((await cdp(page, 'Page.captureScreenshot', { format: 'png' })).data, 'base64'));
};

let failed = 0;
const check = (name, ok) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}`); if (!ok) failed++; };
const settings = { guestModePreference: true, telemetryEnabled: false, logFilePath: log, gameRoot: '', gameRootMigrated: true };
const profile = (name, config) => {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  if (config) fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify(config));
  return dir;
};
const kept = (dir) => JSON.parse(fs.readFileSync(path.join(dir, 'config.json'), 'utf8')).whatsNewSeen;

try {
  const updated = profile('updated', settings);
  gameWrites(true);
  await start(updated);
  await upAndQuiet();
  check('the game runs: the page waits', !(await news()));
  check('and is still to come', !kept(updated));
  await stop();

  gameWrites(false);
  await start(updated);
  await upAndQuiet();
  check('after an update: the page is there by itself', await news());
  check('no tab is marked', await run(BIG, `!document.querySelector('.nav button.on')`));
  check('noted as shown', kept(updated) === version);
  await shoot(BIG, 'app-whats-new.png');
  await run(BIG, `document.querySelector('[data-test="done"]').click()`);
  await sleep(800);
  const tab = await run(BIG, `document.querySelector('.nav button.on')?.textContent ?? 'no tab'`);
  check(`Done: back to Telemetry (${tab}${(await news()) ? ', page still there' : ''})`, !(await news()) && tab === 'Telemetry');
  await run('dist/index.html', `window.logMonitorApi.openSettingsWindow()`);
  await run('settings.html', `new Promise((r) => setTimeout(r, 2500))`);
  await run('settings.html', `[...document.querySelectorAll('button, [role=tab], a, li')].find((e) => e.textContent.trim() === 'About')?.click()`);
  await until('the button in the settings', () => run('settings.html', `!!document.querySelector('[data-test="open-whats-new"]')`), 10_000);
  await sleep(1500);
  await shoot('settings.html', 'app-settings-about.png');
  await run('settings.html', `document.querySelector('[data-test="open-whats-new"]').click()`);
  await sleep(1000);
  check('from the settings: there again', await news());
  await run(BIG, `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`);
  await sleep(500);
  check('Escape closes it', !(await news()));
  await run('settings.html', `document.querySelector('[data-test="open-whats-new"]').click()`);
  await sleep(800);
  await run(BIG, `[...document.querySelectorAll('.nav button')].find((b) => b.textContent === 'Telemetry').click()`);
  await sleep(500);
  check('a tab leaves it too', !(await news()));
  await run('settings.html', `document.querySelector('[data-test="open-whats-new"]').click()`);
  await sleep(800);
  await run(BIG, `[...document.querySelectorAll('.nav button')].find((b) => b.textContent === 'Map').click()`);
  await sleep(500);
  await run('settings.html', `document.querySelector('[data-test="open-whats-new"]').click()`);
  await sleep(500);
  await run(BIG, `document.querySelector('[data-test="done"]').click()`);
  await sleep(500);
  check('opened over the map: Done goes back to the map', (await run(BIG, `document.querySelector('.nav button.on')?.textContent`)) === 'Map');
  await stop();

  await start(updated);
  await upAndQuiet();
  check('the next start: not again', !(await news()));
  await stop();

  const fresh = profile('fresh', null);
  await start(fresh);
  await until('settings of the new PC', () => !!kept(fresh));
  check('a new PC: nothing to tell apart', kept(fresh) === version);
} catch (e) {
  console.error(e, text.slice(-2500));
  failed++;
} finally {
  await stop();
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
