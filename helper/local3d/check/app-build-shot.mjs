/**
 * The built app in development mode with the local builder switched on, against a made-up server on this PC that
 * writes down every request. Pictures: On foot before anything is built (the made-up log was just written, so the
 * game counts as running), after it, on the other body, and a Party card of somebody in other gear.
 *   xvfb-run -a -s "-screen 0 1920x1200x24" node helper/local3d/check/app-build-shot.mjs <outDir> <emptyWorkDir> [on|off]
 * Needs VOIDLOG_LOCAL3D and VOIDLOG_ARCHIVE as the builder does, and port 5324 (the development server's) free.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket, WebSocketServer } from 'ws';

const [out, built, mode = 'on'] = process.argv.slice(2);
const root = path.resolve(import.meta.dirname, '../../..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const heavy = (slot) => `cds_combat_heavy_${slot}_01_02_02`;
const stamp = () => new Date().toISOString();

// ---- the made-up server
const requests = [];
const friendGear = { slots: { helmet: heavy('helmet'), core: heavy('core'), arms: heavy('arms'), legs: heavy('legs'), undersuit: 'cds_undersuit_01_02_02', sidearm: 'klwe_pistol_energy_01' } };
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
  env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: 'http://localhost:5324', VOIDLOG_GEAR_BUILD: mode === 'on' ? '1' : '', VOIDLOG_GEAR_WORK: path.resolve(built) },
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
const shot = async (name) => {
  const s = await cdp(MAIN, 'Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(s.data, 'base64'));
  console.log(`picture ${name} at ${Math.round((Date.now() - began) / 1000)} s, built: ${listed()}`);
};
const listed = () => {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(built, 'models', 'manifest.json'), 'utf8'));
    return `${Object.entries(m.items).map(([c, i]) => `${c}(${Object.keys(i.files).join('')})`).join(' ')}`;
  } catch {
    return 'nothing';
  }
};
/** Waits until these are built: "class body". */
const made = (wanted, ms) => until(`built ${wanted}`, () => {
  const m = JSON.parse(fs.readFileSync(path.join(built, 'models', 'manifest.json'), 'utf8'));
  return wanted.every(([cls, body]) => m.items[cls]?.files[body]);
}, ms);
const began = Date.now();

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
  await run(MAIN, `[...document.querySelectorAll('button')].find((b) => /on foot/i.test(b.textContent)).click()`);
  await sleep(8000);
  await shot('1-on-foot-game-running');
  if (mode === 'on') {
    const mine = [[heavy('core'), 'm'], [heavy('arms'), 'm'], [heavy('legs'), 'm'], ['cds_combat_heavy_backpack_01_02_01', 's'], ['behr_rifle_ballistic_01', 's']];
    await made(mine, 420_000);
    console.log(`own set built after ${Math.round((Date.now() - began) / 1000)} s`);
    await sleep(8000);
    await shot('2-on-foot-built');
    await click('female');
    await made([[heavy('core'), 'f'], [heavy('arms'), 'f'], [heavy('legs'), 'f']], 120_000);
    await sleep(8000);
    await shot('3-on-foot-female-built');
    await click('male');
  } else await sleep(10_000);
  await run(MAIN, `[...document.querySelectorAll('button')].find((b) => /^\\s*party\\s*$/i.test(b.textContent)).click()`);
  await sleep(6000);
  await shot('4-party-first');
  if (mode === 'on') await made([[heavy('helmet'), 'm'], ['klwe_pistol_energy_01', 's']], 420_000).catch(async (e) => {
    await shot('party-failed');
    console.log(await run(MAIN, `document.body.innerText.slice(-1500)`));
    throw e;
  });
  await sleep(10_000);
  await shot('5-party-built');
  if (mode === 'on') {
    await sleep(40_000);
    console.log('helper still open after 40 s idle:', /voidlog-local3d/.test(await new Promise((r) => { let o = ''; const t = spawn('tasklist.exe', []); t.stdout.on('data', (d) => (o += d)); t.on('close', () => r(o)); t.on('error', () => r('?')); })));
  }
} finally {
  fs.writeFileSync(path.join(out, 'app.log'), log);
  fs.writeFileSync(path.join(out, 'requests.txt'), requests.join('\n') + '\n');
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  server.close();
  await sleep(500);
  fs.rmSync(work, { recursive: true, force: true });
  const gear = requests.filter((r) => r.includes('/api/gear-models'));
  console.log(`${requests.length} requests, ${gear.length} for gear models`);
}
process.exit(0);
