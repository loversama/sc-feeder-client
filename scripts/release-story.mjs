/**
 * One run through the built app with a made-up Game.log: own kill, a crash with passengers, a bump, a restart in the
 * middle of the session, a lost connection with a running contract, a click on an event, body cam on and off.
 *   npm run build && node scripts/release-story.mjs [out dir]
 * SHIP_PICTURES=<dir of voidlog.gg's public ships/top/*.webp> serves them as voidlog.gg (else the entries have none).
 * Linux only (xvfb, unshare, x11-utils): nothing leaves the PC, all names are made up. Lines: ok / FAIL / wait (not in
 * this build). The feed's full text is printed after each step: read it, the checks only look for the key sentences.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocket } from 'ws';

const self = fileURLToPath(import.meta.url);
const root = path.resolve(path.dirname(self), '..');
const electron = createRequire(import.meta.url)('electron');
const out = path.resolve(process.argv[2] ?? 'release-story');
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!process.env.STORY_INSIDE) {
  if (!fs.existsSync(path.join(root, 'dist/index.html'))) { console.error('No build: npm run build first'); process.exit(2); }
  execFileSync(path.join(root, 'node_modules/.bin/esbuild'), ['test/telemetry/fake-voidlog-server.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${path.join(root, 'scripts/.out/fake-voidlog-server.mjs')}`, '--log-level=warning'], { cwd: root });
  // a network with no way out; the dummy card keeps the app from calling itself offline
  const child = spawn('unshare', ['-r', '-n', 'sh', '-c', 'ip link set lo up && ip link add d0 type dummy && ip addr add 10.9.9.9/24 dev d0 && ip link set d0 up && exec env -u WAYLAND_DISPLAY xvfb-run -a -s "-screen 0 1920x1080x24" node "$0" "$1"', self, out], { cwd: root, stdio: 'inherit', env: { ...process.env, STORY_INSIDE: '1' } });
  process.exit(await new Promise((r) => child.on('close', r)));
}

let fails = 0;
const say = (status, name, why = '') => console.log(`${status.padEnd(4)} ${name}${why ? `: ${String(why).replace(/\s+/g, ' ').slice(0, 500)}` : ''}`);
const check = (name, ok, why = '') => (ok || fails++, say(ok ? 'ok' : 'FAIL', name, ok ? '' : why));
const has = (re) => ['src', 'electron', 'shared'].some((d) => fs.readdirSync(path.join(root, d), { recursive: true }).some((f) => /\.(ts|vue)$/.test(f) && re.test(fs.readFileSync(path.join(root, d, f), 'utf8'))));

// ---------------------------------------------------------------- the made-up server, website and game
const pictures = process.env.SHIP_PICTURES;
let pictureSite;
if (pictures) {
  const [key, cert] = [path.join(os.tmpdir(), `vl-story-${process.pid}.key`), path.join(os.tmpdir(), `vl-story-${process.pid}.pem`)];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=voidlog.gg'], { stdio: 'ignore' });
  pictureSite = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, r) => {
    const f = path.join(pictures, path.basename(q.url.split('?')[0]));
    if (!q.url.startsWith('/images/ships/top/') || !fs.existsSync(f)) return r.writeHead(404).end();
    r.writeHead(200, { 'content-type': 'image/webp', 'access-control-allow-origin': '*' });
    fs.createReadStream(f).pipe(r);
  }).listen(8443, '127.0.0.1');
  fs.rmSync(key);
}
const { FakeVoidlogServer, makeToken } = await import(pathToFileURL(path.join(root, 'scripts/.out/fake-voidlog-server.mjs')));
const server = new FakeVoidlogServer();
const cam = []; // what the app sent about its body cam: [time, event]
server.handlers.set('bodycam_config', () => (cam.push([Date.now(), 'bodycam_config']), { ok: true, party: true }));
server.handlers.set('bodycam_get', () => ({ ok: true }));
server.handlers.set('submit_bodycam', () => (cam.push([Date.now(), 'submit_bodycam']), { ok: true }));
server.handlers.set('bodycam_stop', () => (cam.push([Date.now(), 'bodycam_stop']), { ok: true }));
const missed = []; // what the server saved while the app was closed
const askedSince = [];
server.handlers.set('missed_events', (data) => (askedSince.push(data?.since), { ok: true, now: new Date().toISOString(), events: missed.splice(0) }));
server.onHttp = (q, r) => {
  // the sign-in is renewed, so the app stays signed in over the restart
  if (q.url.startsWith('/api/auth/refresh')) return r.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ access_token: makeToken('me', Date.now() + 86_400_000), refresh_token: 'r2', user: { id: 'me', username: 'Me_Test', roles: ['user'] } }));
  r.writeHead(404, { 'content-type': 'application/json' }).end('{}');
};
await server.start(5324);
const pings = setInterval(() => server.ping(), 20_000);
const visited = [];
const site = http.createServer((q, r) => (visited.push(q.url), r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>stand-in</title><div id="__nuxt">made-up page</div>'))).listen(0, '127.0.0.1');
await new Promise((r) => site.once('listening', r));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-story-'));
const profile = path.join(work, 'profile');
fs.mkdirSync(profile);
const gameLog = path.join(work, 'LIVE', 'Game.log');
fs.mkdirSync(path.dirname(gameLog));
const stamp = (ms = 0) => new Date(Date.now() + ms).toISOString();
const write = (...lines) => fs.appendFileSync(gameLog, lines.join('\r\n') + '\r\n');
const [ME, FRIEND, M80, GLAD, OTHER] = ['200000000001', '200000000002', '9000000000001', '9000000000002', '9000000000007'];
const MID = 'aaaaaaaa-1111-4222-8333-bbbbbbbbbbbb';
const session = () => `<${stamp()}>    [Cmdline  ] --system-trace-env-id='pub-sc-alpha-500-1234567'`;
const login = () => `<${stamp()}> [Notice] <AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 2 - geid ${ME} - accountId 1 - name Me_Test - state STATE_CURRENT [Team_GameServices][Login]`;
const gone = (ship, cls, owner, reason, killer, killerId) => `<${stamp()}> [Notice] <Vehicle Destroyed> Vehicle '${cls}_${ship}' [${ship}] class '${cls}' (owner player [${owner}], driver [0]) destroyed: reason [${reason}] level [0] -> [2] flags [4066] killer '${killer}' [${killerId}] authority [0] [Team_CGP4][Vehicle]`;
const thrown = (ship, cls) => `<${stamp()}> [Notice] <[ActorState] Dead> [ACTOR STATE][CSCActorControlStateDead::PrePhysicsUpdate] Actor 'Me_Test' [${ME}] ejected from zone '${cls}_${ship}' [${ship}] to zone 'Stanton2_Orison' [9000000000003] due to previous zone being in a destroyed vehicle with detached interior. [Team_ActorFeatures][Actor]`;
const aboard = (id, name, ship, cls) => `<${stamp()}> [Notice] <CEntity::OnOwnerRemoved - unblock removal> Moving zone hosted child id = ${id} name = ${name} to unblock removal of parent id = ${ship} name = ${cls}_${ship} into zone host id = 9000000000003 name = Stanton2_Orison [Team_EntitySystemTech]`;
const bump = (ship, cls) => `<${stamp()}> [Notice] <FatalCollision> Fatal Collision occured for vehicle ${cls}_${ship} [Part: Wing, Pos: x: 1.0, y: 2.0, z: 3.0, Zone: Stanton2_Orison, PlayerPilot: 1] after hitting entity: Hangar_Door_01_123456 [Zone: none - Class: none] [Team_CGP4]`;
const banner = (n, title) => `<${stamp()}> [Notice] <SHUDEvent_OnNotification> Added notification "${title}: " [${n}] to queue. New queue size: 1, MissionId: [${MID}], ObjectiveId: [] [Team_CoreGameplayFeatures][Missions][Comms]`;
const disconnect = () => `<${stamp()}> [Notice] <Channel Disconnected> cause=30028 reason="Remote Disconnect - player inactive" isRemote=1 map="megamap" gamerules="SC_Default" hostType="Replicant" [Team_Network]`;

// ---------------------------------------------------------------- the app
let app, log = '', port;
// a window manager, or the app's window list does not have the stand-in game window
// (xfwm4 needs a session bus of its own)
const wm = spawn('dbus-launch', ['--exit-with-session', 'xfwm4', '--compositor=off', '--sm-client-disable'], { stdio: 'ignore', detached: true });
wm.on('error', () => {});
const until = async (what, fn, ms = 40_000) => { for (const end = Date.now() + ms; ; await sleep(200)) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error(`timed out: ${what}`); } };
async function start() {
  log = '';
  app = spawn(electron, ['.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0', ...(pictures ? ['--host-resolver-rules=MAP voidlog.gg 127.0.0.1:8443', '--ignore-certificate-errors'] : [])], { cwd: root, detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'development', CI: '1', DBUS_SESSION_BUS_ADDRESS: 'unix:path=/dev/null', VOIDLOG_WEB_URL: `http://127.0.0.1:${site.address().port}` } });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => ((log += d), fs.appendFileSync(path.join(out, 'app.log'), d)));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
}
async function quit() {
  const left = new Promise((r) => app.once('exit', () => r(true)));
  process.kill(app.pid, 'SIGTERM');
  const clean = await Promise.race([left, sleep(10_000).then(() => false)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  await sleep(500);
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
const FEED = /dist\/index\.html/;
const find = (re) => until(`window ${re}`, async () => (await pages()).find((p) => re.test(p.url)));
const on = async (expression) => (await cdp(await find(FEED), 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
const feed = async () => String(await on('document.body.innerText'));
const show = async (step) => {
  const text = await feed();
  console.log(`---- the feed ${step}:\n${text.replace(/\n{2,}/g, '\n')}\n----`);
  const data = (await cdp(await find(FEED), 'Page.captureScreenshot', { format: 'png' }))?.data;
  if (data) fs.writeFileSync(path.join(out, `${step.replace(/[^a-z0-9]+/gi, '-')}.png`), Buffer.from(data, 'base64'));
  return text;
};
const count = (text, what) => text.split(what).length - 1;
const png = async (name) => {
  const data = (await cdp(await find(FEED), 'Page.captureScreenshot', { format: 'png' }))?.data;
  if (!data) return;
  fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(data, 'base64'));
  console.log(`picture ${path.join(out, `${name}.png`)}`);
};
/** Open or close every entry that has more to show. */
const fold = (open) => on(`(() => { for (const b of document.querySelectorAll('.story button.toggle')) if (b.getAttribute('aria-expanded') !== '${open}') b.click(); return document.querySelectorAll('.story button.toggle').length; })()`);
async function looks() {
  for (const width of [420, 600]) {
    await on(`(window.resizeTo(${width}, 1040), 1)`);
    await sleep(1500);
    console.log(`     window: ${await on('innerWidth + "x" + innerHeight')}; ship pictures shown: ${await on(`[...document.querySelectorAll('.story img')].filter((i) => i.complete && i.naturalWidth).length`)}`);
    await fold(false);
    await sleep(800);
    await png(`feed-${width}-closed`);
    console.log(`     entries with more to show: ${await fold(true)}`);
    await sleep(800);
    await png(`feed-${width}-open`);
    if (width === 420) console.log(`---- the feed with entries open:\n${(await feed()).replace(/\n{2,}/g, '\n')}\n----`);
  }
  await fold(false);
}

let game;
try {
  fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: gameLog, gameRoot: '', gameRootMigrated: true }));
  write(session(), login());
  await start();
  await find(FEED);
  await until('the app has finished starting as a guest', () => /Guest mode preference set/.test(log), 30_000).catch(() => {});
  await on(`window.logMonitorApi.authStoreTokens({ accessToken: '${makeToken('me', Date.now() + 86_400_000)}', refreshToken: 'r', user: { userId: 'me', username: 'Me_Test', roles: ['user'] } })`);
  await sleep(5000);

  // own kill, a crash with a passenger, a bump, a contract
  write(gone(GLAD, 'ANVL_Gladiator', FRIEND, 'Combat', 'Me_Test', ME), aboard(FRIEND, 'Test_Ava', GLAD, 'ANVL_Gladiator'));
  await sleep(2000);
  write(gone(M80, 'ORIG_m80', FRIEND, 'Collision', 'none', '0'), thrown(M80, 'ORIG_m80'));
  await sleep(3000);
  write(aboard(FRIEND, 'Test_Ava', M80, 'ORIG_m80'));
  await sleep(2000);
  // the server's copies of the others' logs: no ship number, and their own idea of the place
  const M80_DOWN = { reason: 'previous zone being in a destroyed vehicle with detached interior', fromZone: 'ORIG_m80' };
  const crashedAt = stamp(-4000);
  server.emitAll('shared_event', { via: { type: 'party' }, event: { id: '55555555-2222-4333-8444-555555555551', type: 'vehicle_destruction', timestamp: crashedAt, data: { reason: 'Collision', vehicleClass: 'ORIG_m80', vehicle: 'ORIG_m80', victims: ['Test_Ava'], killers: ['Environment'], playerHandle: 'Test_Ava', ownLoss: true, pilotDied: true, location: 'Area18', deathDetails: M80_DOWN } } });
  server.emitAll('shared_event', { via: { type: 'party' }, event: { id: '55555555-2222-4333-8444-555555555552', type: 'death', timestamp: crashedAt, data: { victims: ['Test_Cid'], killers: ['Environment'], playerHandle: 'Test_Cid', shipOwner: 'Test_Ava', location: 'Lorville', deathDetails: M80_DOWN } } });
  // the server's copy of our own death reaches the app after the restart
  missed.push({ id: '55555555-2222-4333-8444-555555555553', type: 'death', timestamp: crashedAt, data: { victims: ['Me_Test'], killers: ['Environment'], playerHandle: 'Me_Test', shipOwner: 'Test_Ava', location: 'Orison', deathDetails: { ...M80_DOWN, fromZone: `ORIG_m80_${M80}` } } });
  await sleep(2000);
  write(bump(OTHER, 'ANVL_Hornet_F7A'));
  await sleep(2000);
  // your own ship, with somebody aboard
  write(gone('9000000000004', 'ORIG_100i', ME, 'Collision', 'none', '0'), thrown('9000000000004', 'ORIG_100i'), aboard('200000000003', 'Test_Bo', '9000000000004', 'ORIG_100i'));
  await sleep(3000);
  write(banner(1, 'Contract Accepted:  Sample Run'), banner(2, 'New Objective: <= UNINITIALIZED =>'));
  await sleep(6000);
  let text = await show('after the first part');
  check('own kill is told', /You destroyed/.test(text), 'no "You destroyed"');
  check('the crash with a passenger is told as one entry', count(text.toLowerCase(), 'm80 crashed') === 1 && /Test_Ava.s M80 crashed/.test(text), `${count(text.toLowerCase(), 'm80 crashed')} entries`);
  const oneCrash = (t) => /You and 2 others died when\s+Test_Ava.s\s+M80\s+crashed/i.test(t) && !/crashed your\s+(Origin )?M80/i.test(t) && !/Test_Cid died|Area18|Lorville/.test(t);
  check('one crash: everybody in one entry, the right owner and place', oneCrash(text), 'see the feed above');
  check('the bump names the ship', !/Your Player/.test(text), 'it says "Your Player\'s"');
  check('the bump shows', /hangar door|Hornet/i.test(text), 'nothing about the collision');
  check('the contract shows', /Sample Run/.test(text), 'no contract');
  check('no game placeholder text', !/UNINITIALIZED/.test(text), 'the placeholder is in the feed');

  await looks();
  text = await feed();

  // a restart in the middle of the session
  const before = text;
  check('the app quits cleanly', await quit(), log.slice(-500));
  // while it is closed: somebody destroys a ship, and an old event the feed must sort in below
  const closedAt = Date.now();
  missed.push(
    { id: '33333333-2222-4333-8444-555555555555', type: 'player_kill', timestamp: stamp(-3_600_000), data: { killers: ['Test_Old'], victims: ['Me_Test'], weapon: 'klwe_pistol_energy_01' } },
    { id: '44444444-2222-4333-8444-555555555555', type: 'player_kill', timestamp: stamp(), data: { killers: ['Me_Test'], victims: ['Test_Missed'], weapon: 'klwe_pistol_energy_01' } },
  );
  await sleep(1500);
  await start();
  await find(FEED);
  const since = Date.now();
  await until('the earlier entries', async () => /You destroyed/.test(await feed()), 60_000).catch(() => {});
  console.log(`     earlier entries on screen ${Math.round((Date.now() - since) / 1000)} s after the restart`);
  await sleep(5000);
  text = await show('after a restart');
  check('restart: nothing doubled', count(text, 'crashed') === count(before, 'crashed') && count(text, 'You destroyed') === count(before, 'You destroyed') && count(text, 'Contract accepted') === count(before, 'Contract accepted'), 'a count changed');
  const order = (t) => ['Contract accepted', 'm80 crashed', 'You destroyed'].map((w) => t.toLowerCase().indexOf(w.toLowerCase()));
  check('restart: one crash is still one entry with the right owner', oneCrash(text), 'see the feed above');
  check('restart: newest still on top', order(text).every((i, n, a) => i >= 0 && (!n || i > a[n - 1])), JSON.stringify(order(text)));

  check('restart: the app asks from before it was closed', askedSince.length >= 2 && Date.parse(askedSince.at(-1)) < closedAt, JSON.stringify(askedSince));
  check('restart: what happened while closed is in the feed, once', count(text, 'Test_Missed') === 1 && count(text, 'Test_Old') === 1, `${count(text, 'Test_Missed')} and ${count(text, 'Test_Old')}`);
  check('restart: each at its own time', text.indexOf('Test_Missed') < text.indexOf('You destroyed') && text.indexOf('Test_Old') > text.indexOf('You destroyed'), 'wrong order');

  // a lost connection with a running contract
  write(disconnect());
  await sleep(6000);
  text = await show('after the lost connection');
  if (!has(/contract no longer tracked/i)) say('wait', 'lost connection: the contract is dropped', '#255 is not in this build');
  else {
    check('lost connection: one line says the contract is no longer tracked', count(text.toLowerCase(), 'contract no longer tracked') === 1, `${count(text.toLowerCase(), 'contract no longer tracked')} lines`);
    check('lost connection: nothing is called failed', !/Contract Failed/i.test(text), 'a failed line');
  }

  // a click on an event the server knows
  const id = '11111111-2222-4333-8444-555555555555';
  // a kill somebody shares with us: an entry of its own (a death we know next to nothing about is one quiet line)
  server.emitAll('shared_event', { via: { type: 'party' }, event: { id, type: 'player_kill', timestamp: stamp(), data: { killers: ['Test_Gus'], victims: ['Test_Fen'], weapon: 'klwe_pistol_energy_01' } } });
  await sleep(3000);
  const clicked = await on(`(() => { const hit = [...document.querySelectorAll('body *')].filter((e) => /Test_Fen/.test(e.textContent)).sort((a, b) => a.textContent.length - b.textContent.length)[0]; if (!hit) return false; (hit.closest('.story') ?? hit).click(); return true; })()`);
  await show('with a shared event');
  check('the shared event is in the feed', clicked === true, 'not found');
  await sleep(4000);
  if (!has(/openServerEvent/)) say('wait', 'a click opens the event page', '#253 is not in this build');
  else check('a click opens the event page', visited.some((u) => u.startsWith(`/event/${id}`)), `asked for: ${visited.join(' ')}`);

  // body cam on and off: a stand-in game window (title and process name as the game's)
  const fake = path.join(work, 'StarCitizen.exe');
  fs.copyFileSync('/usr/bin/xmessage', fake);
  fs.chmodSync(fake, 0o755);
  game = spawn(fake, ['-title', 'Star Citizen', '-geometry', '640x360+100+100', 'made-up game window'], { stdio: 'ignore' });
  const running = setInterval(() => write(`<${stamp()}> [Notice] <ContextEstablisherTaskFinished> made up [Team_Network]`), 2000);
  await sleep(3000);
  // Wine sets the owner of its windows, an X toolkit program does not
  execFileSync('xprop', ['-name', 'Star Citizen', '-f', '_NET_WM_PID', '32c', '-set', '_NET_WM_PID', String(game.pid)]);
  // the body cam is switched in the settings window only
  await on(`(window.logMonitorApi.openSettingsWindow(), 1)`);
  const SETTINGS = /settings\.html/;
  const inSettings = async (expression) => (await cdp(await find(SETTINGS), 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }))?.result?.value;
  await find(SETTINGS);
  await sleep(3000);
  try {
    console.log(`     windows: ${execFileSync('xwininfo', ['-root', '-tree']).toString().split('\n').filter((l) => /Star|xmessage|window manager|xfwm/i.test(l)).join(' | ').slice(0, 600)}; game window process ${game.exitCode === null ? 'alive' : `gone (${game.exitCode})`}; window manager ${wm.exitCode === null ? 'alive' : `gone (${wm.exitCode})`}`);
  } catch (e) { console.log(`     xwininfo: ${e.message}`); }
  const t0 = Date.now();
  const answer = await cdp(await find(SETTINGS), 'Runtime.evaluate', { expression: `window.logMonitorApi.invoke('bodycam:set-settings', { enabled: true, party: true }).then((r) => JSON.stringify(r).slice(0, 600))`, awaitPromise: true, returnByValue: true });
  console.log(`     switched on: ${JSON.stringify(answer).slice(0, 900)}`);
  await until('a body cam picture', () => cam.some(([t, e]) => e === 'submit_bodycam' && t >= t0), 60_000).catch(() => {});
  const sent = cam.filter(([t, e]) => t >= t0 && e === 'submit_bodycam').length;
  console.log(`     diagnose: ${String(await inSettings(`window.logMonitorApi.invoke('bodycam:diagnose').then((x) => JSON.stringify(x))`)).slice(0, 900)}`);
  check('body cam on: a picture is sent', sent > 0, `state: ${await inSettings(`window.logMonitorApi.invoke('bodycam:get').then((x) => JSON.stringify([x.status, x.gameRunning, x.gameDetection]))`)}`);
  const off = Date.now();
  await inSettings(`window.logMonitorApi.invoke('bodycam:set-settings', { enabled: false }).then(() => 1)`);
  await sleep(20_000);
  check('body cam off: no picture afterwards', !cam.some(([t, e]) => e === 'submit_bodycam' && t > off + 1000), 'a picture after the switch-off');
  check('body cam off: the server is told', cam.some(([t, e]) => (e === 'bodycam_stop' || e === 'bodycam_config') && t >= off), 'no stop');
  clearInterval(running);
  check('the app quits cleanly at the end', await quit(), log.slice(-500));
} catch (e) {
  fails++;
  say('FAIL', 'the run stopped', e.message);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
}
game?.kill();
try { process.kill(-wm.pid, 'SIGKILL'); } catch { /* gone */ }
site.close();
pictureSite?.close();
clearInterval(pings);
await server.stop();
fs.rmSync(work, { recursive: true, force: true });
console.log(`\n${fails} FAIL; pictures and app.log in ${out}`);
process.exit(fails ? 1 : 0);
