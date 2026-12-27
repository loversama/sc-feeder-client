import { execFileSync } from 'node:child_process';
/**
 * The built app as a player gets it (2D, no switch in the environment), against a made-up server on this PC that
 * writes down every request: the button, the question, the yes, building, pause, the settings card, off and delete,
 * each at three window sizes.
 *   xvfb-run -a -s "-screen 0 1920x1200x24" node helper/local3d/check/app-3d-shot.mjs <outDir> <emptyWorkDir>
 * Needs VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE as the builder does, and port 5324 (the development server's) free.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket, WebSocketServer } from 'ws';

const [out, built] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const heavy = (slot) => `cds_combat_heavy_${slot}_01_02_02`;
const stamp = () => new Date().toISOString();

// ---- the made-up server
const requests = [];
const friendGear = { injuries: { armL: 2, legR: 1, head: 3 }, slots: { helmet: heavy('helmet'), core: heavy('core'), arms: heavy('arms'), legs: heavy('legs'), undersuit: 'cds_undersuit_01_02_02', sidearm: 'klwe_pistol_energy_01' } };
const roster = { ships: [], members: [{ userId: 'cam-1', name: 'Test_Ava', status: 'foot', health: 88, o2: 100 }] };
const answers = {
  '/api/auth/login': () => ({ access_token: `x.${Buffer.from(JSON.stringify({ exp: 4102444800 })).toString('base64url')}.x`, refresh_token: 'made-up', user: { id: 'me-1', username: 'Test_Pilot', roles: ['user'] } }),
  '/api/auth/refresh': () => answers['/api/auth/login'](),
  '/api/overlay/my-orgs': () => ({ orgs: [] }),
  '/api/overlay/party/me': () => ({ selfId: 'me-1', party: { name: 'Test party', source: 'game' }, roster }),
  '/api/telemetry/board/party': () => ({ generatedAt: stamp(), players: [{ userId: 'cam-1', username: 'Test_Ava', clientId: '', capturedAt: stamp(), receivedAt: stamp(), gear: friendGear, snapshot: { actor: { vitals: { health: { current: 88, max: 100 }, heart_rate: 90 }, state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT' } } } }], timeline: [] }),
};
const server = http.createServer((q, r) => {
  const url = q.url.split('?')[0];
  requests.push(`${q.method} ${q.url}`);
  const answer = answers[url]?.();
  r.writeHead(answer ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify(answer ?? {}));
});
// as much of the live connection as the Party page waits for: it opens, joins and gets a yes to whatever it asks
new WebSocketServer({ server }).on('connection', (socket) => {
  socket.send(`0${JSON.stringify({ sid: 'made-up', upgrades: [], pingInterval: 25000, pingTimeout: 60000, maxPayload: 1e6 })}`);
  socket.on('message', (raw) => {
    const [, type, space = '', ack] = String(raw).match(/^4([02])(\/[^,]*,)?(\d*)/) ?? [];
    if (type === '0') {
      socket.send(`40${space}{"sid":"made-up"}`);
      if (space === '/client,') socket.send(`42${space}["authenticated",{"userId":"me-1","username":"Test_Pilot"}]`);
    }
    else if (type === '2' && ack) {
      const party = String(raw).includes('"subscribe_party_board"') ? { ok: true, selfId: 'me-1', roster } : { ok: true, success: true };
      socket.send(`43${space}${ack}${JSON.stringify([party])}`);
    }
  });
});
await new Promise((r, no) => server.once('error', no).listen(5324, 'localhost', r));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-local3d-'));
const profile = path.join(work, 'profile');
const gameLog = path.join(work, 'LIVE', 'Game.log');
fs.mkdirSync(profile);
fs.mkdirSync(path.dirname(gameLog));
fs.mkdirSync(out, { recursive: true });
const write = (...lines) => fs.appendFileSync(gameLog, lines.join('\r\n') + '\r\n');
let id = 9000001;
const wear = (cls, port) => (id++, `<${stamp()}> [Notice] <AttachmentReceived> Player[Test_Pilot] Attachment[${cls}_${id}, ${cls}, ${id}] Status[persistent] Port[${port}] Elapsed[1.000000] [Team_ActorFeatures][Inventory]`);
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ guestModePreference: true, telemetryEnabled: false, logFilePath: gameLog, gameRoot: '', gameRootMigrated: true }));
write(`<${stamp()}>    [Cmdline  ] --system-trace-env-id='pub-sc-alpha-500-1234567'`,
  `<${stamp()}> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid 200000000001 - accountId 1 - name Test_Pilot - state STATE_CURRENT [Team_GameServices][Login]`);

const electron = createRequire(import.meta.url)('electron');
const app = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', '--enable-unsafe-swiftshader', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], {
  cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: 'http://localhost:5324', VOIDLOG_GEAR_WORK: path.resolve(built) },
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
const click = (text) => run(MAIN, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${text}').click()`);
const SIZES = { L: [1280, 842], M: [1078, 645], S: [420, 600] };
const ASK = /local3d-ask\.html/;
const SETTINGS = /settings\.html/;
/** A picture at a window size; the size stays until the next one. */
async function shot(re, name, sizes = ['L']) {
  for (const size of sizes) {
    const [width, height] = SIZES[size];
    const target = await until(`window ${re}`, async () => (await pages()).find((p) => re.test(p.url)));
    const ws = new WebSocket(target.webSocketDebuggerUrl, { maxPayload: 1 << 27 });
    await new Promise((r, no) => (ws.on('open', r), ws.on('error', no)));
    let n = 0;
    const call = (method, params = {}) => new Promise((r) => {
      const at = ++n;
      const on = (m) => { const d = JSON.parse(m); if (d.id === at) (ws.off('message', on), r(d.result)); };
      ws.on('message', on);
      ws.send(JSON.stringify({ id: at, method, params }));
    });
    await call('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await sleep(1500);
    // a narrow window stacks the panels: the figure's one is brought into view
    if (re === MAIN) await call('Runtime.evaluate', { expression: `document.querySelector('.who')?.scrollIntoView({ block: 'start' })` });
    await sleep(300);
    const s = await Promise.race([call('Page.captureScreenshot', { format: 'png' }), sleep(20_000)]);
    if (s) fs.writeFileSync(path.join(out, `${name}-${size}.png`), Buffer.from(s.data, 'base64'));
    console.log(`picture ${name}-${size}${s ? '' : ' FAILED'}`);
    await call('Emulation.clearDeviceMetricsOverride');
    ws.close();
  }
}
const all = ['L', 'M', 'S'];
const state = () => run(MAIN, `window.voidlogLocal3d.state()`);
const press3d = () => run(MAIN, `document.querySelector('.x3 .b').click()`);
const tab = (name) => run(MAIN, `[...document.querySelectorAll('button')].find((b) => b.textContent.trim().toLowerCase() === '${name}').click()`);
const open = async () => !!(await pages()).find((p) => ASK.test(p.url));
const manifest = () => JSON.parse(fs.readFileSync(path.join(built, 'models', 'manifest.json'), 'utf8'));
const began = Date.now();
const at = () => `${Math.round((Date.now() - began) / 1000)} s`;

try {
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  await until('start', () => /Guest mode preference set/.test(log), 45_000).catch(() => {});
  await sleep(4000);
  write(`<${stamp()}> [Notice] Loading GameModeRecord='SC_Default'`, wear('body_01_noMagicPocket', 'Body_ItemPort'), wear('cds_undersuit_01_02_02', 'Armor_Undersuit'),
    wear(heavy('core'), 'Armor_Torso'), wear(heavy('arms'), 'Armor_Arms'), wear(heavy('legs'), 'Armor_Legs'),
    wear('cds_combat_heavy_backpack_01_02_01', 'backpack'), wear('behr_rifle_ballistic_01', 'wep_stocked_2'));
  console.log('signed in:', await run(FEED, `window.logMonitorApi.authLogin('Test_Pilot', 'made-up').then((r) => r.success)`));
  await sleep(3000);
  await until('Telemetry button', () => run(FEED, `!!document.querySelector('.tb')`));
  await run(FEED, `document.querySelector('.tb').click()`);
  await until('the pages', () => run(MAIN, `[...document.querySelectorAll('button')].some((b) => /on foot/i.test(b.textContent))`));
  await tab('on foot');
  await sleep(8000);
  console.log('before the yes:', JSON.stringify(await state()), 'builder folder there:', fs.existsSync(built + '/models'));
  await shot(MAIN, '1-2d', all);
  await press3d();
  await until('the question', open);
  await sleep(2000);
  await shot(ASK, '2-question', all);
  // the whole screen: the question lies over the page, which a picture of its own view can't show
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'x11grab', '-video_size', '1920x1200', '-i', process.env.DISPLAY, '-frames:v', '1', path.join(out, '2-question-screen.png')]);
  console.log('focus in the question:', await run(ASK, `document.activeElement.id`));
  await run(ASK, `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
  await until('closed by Escape', async () => !(await open()));
  console.log('after Escape yes:', (await state()).yes);
  await press3d();
  await until('the question again', open);
  await sleep(1500);
  await run(ASK, `document.querySelector('.go').click()`);
  await until('closed after the yes', async () => !(await open()));
  console.log('after Build 3D:', JSON.stringify(await state()), at());
  await sleep(2500);
  console.log('page:', JSON.stringify(await run(MAIN, `[!!document.querySelector('.who'), document.querySelector('.x3')?.outerHTML.slice(0, 300) ?? null, document.body.innerText.slice(0, 200)]`)));
  await shot(MAIN, '2b-after-yes');
  console.log('status:', await run(MAIN, `document.querySelector('.x3')?.innerText`), '| waiting:', (await state()).why);
  // the made-up log was just written: the game counts as running until the processes were looked at
  await until('building', async () => /Building/.test(await run(MAIN, `document.querySelector('.x3')?.innerText ?? ''`)), 120_000);
  await shot(MAIN, '3-building', all);
  await run(MAIN, `document.querySelector('.x3 .p').click()`);
  await sleep(3000);
  console.log('paused:', (await state()).why, '| helper running:', helpers());
  await shot(MAIN, '4-paused');
  await run(FEED, `window.logMonitorApi.openSettingsWindow()`);
  await until('settings', async () => (await pages()).find((p) => SETTINGS.test(p.url)));
  await sleep(4000);
  await shot(SETTINGS, '5-settings-paused', all);
  await run(SETTINGS, `window.voidlogLocal3d.pause(false)`);
  await sleep(6000);
  await shot(SETTINGS, '6-settings-building', all);
  const mine = [[heavy('core'), 'm'], [heavy('arms'), 'm'], [heavy('legs'), 'm'], ['cds_combat_heavy_backpack_01_02_01', 's'], ['behr_rifle_ballistic_01', 's']];
  await until('own set', () => { const m = manifest(); return mine.every(([c, b]) => m.items[c]?.files[b]); }, 600_000);
  console.log('own set built at', at());
  await sleep(8000);
  await shot(MAIN, '7-ready', all);
  // one on/off: switched in the settings, the button follows
  await run(SETTINGS, `document.querySelector('[data-test=local3d-on] input').click()`);
  await sleep(3000);
  console.log('off in settings, button pressed:', await run(MAIN, `document.querySelector('.x3 .b').getAttribute('aria-pressed')`), '| helper running:', helpers());
  await shot(MAIN, '8-off');
  await shot(SETTINGS, '9-settings-off');
  await run(SETTINGS, `document.querySelector('[data-test=local3d-delete]').click()`);
  await sleep(800);
  console.log('focus after Delete:', await run(SETTINGS, `document.activeElement.textContent.trim()`));
  await shot(SETTINGS, '10-settings-delete');
  await run(SETTINGS, `document.querySelector('[data-test=local3d-delete-yes]').click()`);
  await sleep(4000);
  console.log('after delete:', JSON.stringify(await state()), 'models left:', fs.existsSync(built + '/models'));
  await shot(SETTINGS, '11-settings-deleted');
  await tab('party');
  await sleep(6000);
  await shot(MAIN, '12-party-2d', all);
  await tab('cams');
  await sleep(5000);
  await shot(MAIN, '13-cams-2d');
} finally {
  fs.writeFileSync(path.join(out, 'app.log'), log);
  fs.writeFileSync(path.join(out, 'requests.txt'), requests.join('\n') + '\n');
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  server.close();
  await sleep(500);
  fs.rmSync(work, { recursive: true, force: true });
  const gear = requests.filter((r) => r.includes('/api/gear-models'));
  console.log(`${requests.length} requests, ${gear.length} for gear models`, gear.slice(0, 5));
}
process.exit(0);

function helpers() {
  // only this run's: by the folder it writes into
  return fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p)).filter((p) => {
    try {
      const line = fs.readFileSync(`/proc/${p}/cmdline`, 'utf8');
      return line.includes('voidlog-local3d\0') && line.includes(path.resolve(built));
    } catch {
      return false;
    }
  }).length;
}
