/**
 * The built app in development mode on its own throwaway data folder, with a made-up Game.log that wears the set:
 * opens On foot and takes a picture. Models come from the given folder (VOIDLOG_GEAR_DIR). Linux, after
 * `npx vite build`, from the repository root:
 *   xvfb-run -a -s "-screen 0 1920x1200x24" node helper/local3d/check/onfoot-shot.mjs <modelsDir> <out.png> [nohelmet|on] [m|f]
 * Reaches no real website or server and draws without the graphics card.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const [models, picture, mode = '', body = 'm'] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const site = http.createServer((q, r) => r.writeHead(404, { 'content-type': 'application/json' }).end('{}')).listen(0, '127.0.0.1');
await new Promise((r) => site.once('listening', r));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-local3d-'));
const profile = path.join(work, 'profile');
const gameLog = path.join(work, 'LIVE', 'Game.log');
fs.mkdirSync(profile);
fs.mkdirSync(path.dirname(gameLog));
const stamp = () => new Date().toISOString();
const write = (...lines) => fs.appendFileSync(gameLog, lines.join('\r\n') + '\r\n');
let id = 9000001;
const wear = (cls, port) => (id++, `<${stamp()}> [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_${id}, ${cls}, ${id}] Status[persistent] Port[${port}] Elapsed[1.000000] [Team_ActorFeatures][Inventory]`);
const heavy = (slot) => `cds_combat_heavy_${slot}_01_02_02`;
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ guestModePreference: true, telemetryEnabled: false, logFilePath: gameLog, gameRoot: '', gameRootMigrated: true }));
write(`<${stamp()}>    [Cmdline  ] --system-trace-env-id='pub-sc-alpha-500-1234567'`,
  `<${stamp()}> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid 200000000001 - accountId 1 - name Test_Pilot - state STATE_CURRENT [Team_GameServices][Login]`);

const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
  cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}`, VOIDLOG_GEAR_DIR: path.resolve(models) },
});
let log = '';
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const until = async (what, fn, ms = 40_000) => { for (const end = Date.now() + ms; ; await sleep(200)) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); } };
let port;
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((t) => t.type === 'page');
async function cdp(re, method, params = {}) {
  const target = await until(`window ${re}`, async () => (await pages()).find((p) => re.test(p.url)));
  const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 27 });
  await new Promise((r, no) => (ws.on('open', r), ws.on('error', no)));
  const answer = new Promise((r) => ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result); }));
  ws.send(JSON.stringify({ id: 1, method, params }));
  const result = await Promise.race([answer, sleep(30_000)]);
  ws.close();
  return result;
}
const FEED = /dist\/index\.html/;
const MAIN = /web-content\.html/;
const run = async (re, expression) => (await cdp(re, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;

try {
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  await until('start', () => /Guest mode preference set/.test(log), 45_000).catch(() => {});
  await sleep(4000);
  write(`<${stamp()}> [Notice] Loading GameModeRecord='SC_Default'`, wear('body_01_noMagicPocket', 'Body_ItemPort'), wear('cds_undersuit_01_02_02', 'Armor_Undersuit'),
    wear(heavy('core'), 'Armor_Torso'), wear(heavy('arms'), 'Armor_Arms'), wear(heavy('legs'), 'Armor_Legs'),
    ...(mode === 'nohelmet' ? [] : [wear(heavy('helmet'), 'Armor_Helmet')]),
    wear('cds_combat_heavy_backpack_01_02_01', 'backpack'), wear('behr_rifle_ballistic_01', 'wep_stocked_2'));
  await sleep(3000);
  await until('Telemetry button', () => run(FEED, `!!document.querySelector('.tb')`));
  await run(FEED, `document.querySelector('.tb').click()`);
  await until('the pages', () => run(MAIN, `[...document.querySelectorAll('button')].some((b) => /on foot/i.test(b.textContent))`));
  await run(MAIN, `[...document.querySelectorAll('button')].find((b) => /on foot/i.test(b.textContent)).click()`);
  await until('the figure', () => run(MAIN, `!!document.querySelector('.tl-panel canvas')`), 15_000).catch((e) => console.log(e.message));
  if (body === 'f') await run(MAIN, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Female').click()`);
  await sleep(8000);
  console.log(await run(MAIN, `[...document.querySelectorAll('.tl-panel')].map((p) => p.getAttribute('aria-label') + ': ' + p.innerText.replace(/\\s+/g, ' ').slice(0, 300)).join('\\n')`));
  const shot = await cdp(MAIN, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(picture, Buffer.from(shot.data, 'base64'));
  console.log(`picture ${picture}`);
} finally {
  fs.writeFileSync(`${picture}.log`, log);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  site.close();
  await sleep(500);
  fs.rmSync(work, { recursive: true, force: true });
}
process.exit(0);
