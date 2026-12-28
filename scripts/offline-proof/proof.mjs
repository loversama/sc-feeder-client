// The built app against a made-up voidlog.gg, website and github inside a network namespace with no way out.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import https from 'node:https'; import os from 'node:os';
import { createRequire } from 'node:module';
const { WebSocket, WebSocketServer } = createRequire(import.meta.url)('ws');
const [exe, cert, key] = process.argv.slice(2);
const here = path.dirname(new URL(import.meta.url).pathname);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 60000) => { for (const end = Date.now() + ms; ; await sleep(300)) { const v = await Promise.resolve().then(fn).catch(() => null); if (v) return v; if (Date.now() > end) throw new Error('timed out: ' + what); } };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-offline-'));
const userData = path.join(dir, 'config', 'VOIDLOG.GG Client'); fs.mkdirSync(userData, { recursive: true });
const game = path.join(dir, 'game', 'LIVE'); fs.mkdirSync(game, { recursive: true });
const gameLog = path.join(game, 'Game.log');
const jwt = (o) => 'h.' + Buffer.from(JSON.stringify(o)).toString('base64url') + '.sig';
const TOKEN = jwt({ sub: 'me', userId: 'me', username: 'Me_Test', exp: Math.floor(Date.now() / 1000) + 86400 });
let phase = 'seed';
const got = []; // every request, handshake and message that reached the stand-in
const logText = []; // every Game.log text that arrived
const note = (kind, what, carries) => got.push({ phase, at: Date.now(), kind, what, carries: carries.join(', ') });
const about = (headers, text) => {
  const all = `${headers?.authorization ?? ''}\n${headers?.cookie ?? ''}\n${text}`;
  const found = [];
  if (/Bearer h\./.test(headers?.authorization ?? '')) found.push('the sign-in');
  if (/access_token=h\.|refresh_token=[^;]|user_data=/.test(headers?.cookie ?? '')) found.push('sign-in cookie');
  if (/Me_Test/.test(all)) found.push('the name');
  if (/"clientId"/.test(text)) found.push('install id');
  if (/"refreshToken"|"token":"h\./.test(text)) found.push('a token');
  if (os.hostname().length > 3 && text.includes(os.hostname())) found.push('computer name');
  return found;
};
// the website, as far as this needs it: it asks the API who it is every 3 s, with whatever it holds
const page = `<!doctype html><div id="__nuxt">made-up site</div><script>
  const ask = () => fetch('https://api.voidlog.gg/api/site-probe', { credentials: 'include', headers: { Authorization: 'Bearer session-valid' } }).catch(() => {});
  ask(); setInterval(ask, 3000);</script>`;
const server = https.createServer({ cert: fs.readFileSync(cert), key: fs.readFileSync(key) }, (req, res) => {
  let body = ''; req.on('data', (d) => (body += d));
  req.on('end', () => {
    const host = String(req.headers.host).split(':')[0];
    const p = req.url.split('?')[0];
    const cors = { 'access-control-allow-origin': req.headers.origin ?? '*', 'access-control-allow-credentials': 'true', 'access-control-allow-headers': 'authorization, content-type', 'access-control-allow-methods': '*' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    note('http', `${req.method} ${host}${p.replace(/\/users\/.+/, '/users/*')}`, about(req.headers, req.url + ' ' + body));
    const json = (o) => res.writeHead(200, { 'content-type': 'application/json', ...cors }).end(JSON.stringify(o));
    if (host === 'voidlog.gg' && !/^\/(images|wiki-index|paint)/.test(p)) return res.writeHead(200, { 'content-type': 'text/html' }).end(page);
    if (p === '/api/auth/refresh') return json({ access_token: TOKEN, refresh_token: 'r2', user: { id: 'me', username: 'Me_Test', roles: ['user'] } });
    if (p === '/api/auth/register-guest') return json({ guestToken: jwt({ clientId: 'x', type: 'guest', exp: 4e9 }) });
    res.writeHead(404, cors).end('{}');
  });
});
const io = new WebSocketServer({ server });
io.on('connection', (ws, req) => {
  const send = (m) => ws.readyState === 1 && ws.send(m);
  note('socket', `connect ${req.url.split('?')[0]}`, about(req.headers, ''));
  send('0{"sid":"s","upgrades":[],"pingInterval":20000,"pingTimeout":20000,"maxPayload":1000000}');
  const beat = setInterval(() => send('2'), 20000);
  ws.on('close', () => clearInterval(beat));
  ws.on('message', (d) => {
    const m = /^4([02])(\/[^,]*,)?(\d*)(.*)$/s.exec(String(d));
    if (!m) return;
    const [, type, ns = '', id, rest] = m;
    if (type === '0') { note('socket', `sign in ${ns}`, about(null, rest)); send(`40${ns}{"sid":"s"}`); return send(`42${ns}["authenticated",{"logAck":true}]`); }
    const [name, payload] = JSON.parse(rest);
    if (name === 'ping') return send(`42${ns}["pong",{}]`);
    if (name === 'submit_log_chunk') logText.push({ phase, chunk: payload.chunk });
    note('socket', `${ns.replace(',', '')} ${name}${name === 'submit_telemetry' ? ' ' + payload.kind : ''}`, about(null, JSON.stringify(payload)));
    if (id) send(`43${ns}${id}[{"ok":true}]`);
  });
});
await new Promise((r) => server.listen(443, '127.0.0.1', r));
const fake = spawn('node', [path.join(here, '.out', 'fake-game.mjs'), '2942'], { stdio: 'ignore' });

// the made-up game writes a line a second; each names the time it was written in
let writing = true, n = 0;
const written = {};
const line = (text) => fs.appendFileSync(gameLog, `<${new Date().toISOString()}> [Notice] ${text}\n`);
line('<AccountLoginCharacterStatus_Character> Character: createdAt 1 - updatedAt 1 - geid 1234 - accountId 1 - name Me_Test - state STATE_CURRENT [Team_GameServices][Login]');
const writer = setInterval(() => {
  if (!writing) return;
  const tag = `Test_${phase}_${++n}`;
  (written[phase] ??= []).push(tag);
  line(`<Actor Death> CActor::Kill: '${tag}' [${2000 + n}] in zone 'OOC_Stanton_1' killed by 'Me_Test' [1234] using 'unknown' [Class unknown] with damage type 'Bullet' from direction x: 0, y: 0, z: 0 [Team_ActorTech][Actor]`);
}, 1000);
const next = async (name) => { writing = false; await sleep(1500); phase = name; };

fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({ guestModePreference: true, hasShownInitialLogin: true, whatsNewSeen: '999.0.0', gameRoot: path.join(dir, 'game'), gameRootMigrated: true, logFilePath: gameLog, telemetryEnabled: true, telemetryShare: true, playSoundEffects: false, showNotifications: false }));
let app, log = '', ws, seq = 0, devtools;
const evOn = async (re, expression) => { const t = await until(String(re), async () => (await devtools()).find((p) => re.test(p.url)), 20000); const s = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => s.on('open', r)); const v = await new Promise((r) => { s.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result?.result?.value); }); s.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } })); setTimeout(() => r('no answer'), 8000); }); s.close(); return v; };
const start = async () => {
  log = '';
  app = spawn(exe, ['--no-sandbox', '--disable-gpu', '--ignore-certificate-errors', '--remote-debugging-port=0'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, XDG_CACHE_HOME: path.join(dir, 'cache'), XDG_CONFIG_HOME: path.join(dir, 'config'), ELECTRON_DISABLE_SANDBOX: '1', NODE_EXTRA_CA_CERTS: path.resolve(cert), NODE_TLS_REJECT_UNAUTHORIZED: '0', CI: '1' } });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => { log += d; });
  const port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
  const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const t = await until('feed', async () => (await pages()).find((p) => /dist\/index\.html/.test(p.url)));
  ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => ws.on('open', r));
  await sleep(3000);
  devtools = pages;
  return pages;
};
const ev = (expression) => new Promise((r) => { const id = ++seq; const on = (m) => { const d = JSON.parse(m); if (d.id !== id) return; ws.off('message', on); r(d.result?.result?.value); }; ws.on('message', on); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture: true } })); setTimeout(() => r('no answer'), 10000); });
const stop = async () => { const gone = new Promise((r) => app.once('exit', r)); app.kill('SIGTERM'); await Promise.race([gone, sleep(8000)]); try { process.kill(-app.pid, 'SIGKILL'); } catch {} await sleep(2000); };
const offline = async (on, name) => { await next(name); await ev(`window.logMonitorApi.setApiSettings({ offlineMode: ${on} })`); };
const siteOpen = async (pages) => (await pages()).some((p) => /^https:\/\/voidlog\.gg\/map/.test(p.url));

let code = 0;
const probe = async () => console.log(`${phase}: page's own request -> ${await evOn(/^https:\/\/voidlog\.gg\/map/, "fetch('https://api.voidlog.gg/api/site-probe', { credentials: 'include', headers: { Authorization: 'Bearer session-valid' } }).then((r) => r.status).catch((e) => String(e))")}; page cookies: ${await evOn(/^https:\/\/voidlog\.gg\/map/, "document.cookie.split(';').map((c) => c.trim().split('=')[0]).filter(Boolean).join(' ') || 'none'")}`);
try {
  // before: signed in, the website open in the big window, then offline mode switched on in the app
  let pages = await start();
  await ev(`window.logMonitorApi.authStoreTokens({ accessToken: '${TOKEN}', refreshToken: 'r', user: { userId: 'me', username: 'Me_Test', roles: ['user'] } })`);
  await sleep(2000);
  await ev('window.voidlogTelemetry.open(null)');
  await evOn(/web-content\.html/, `window.voidlogMainView.open('map', '/map?location=Stanton4')`);
  await until('site view', () => siteOpen(pages), 30000);
  writing = true; await sleep(15000); await probe();
  console.log('seed: signed in', JSON.stringify(await ev('window.logMonitorApi.authGetStatus().then((s) => s.isAuthenticated)')), ', website open', await siteOpen(pages));
  await next('switching'); await ev('window.logMonitorApi.setApiSettings({ offlineMode: true })'); await sleep(2000);
  await stop();
  // (a) offline on at start
  phase = 'a'; pages = await start(); writing = true; await sleep(30000); await probe(); await sleep(30000);
  console.log('a: website view restored at start', await siteOpen(pages), '; offline', JSON.stringify(await ev('window.logMonitorApi.getApiSettings()')));
  await offline(false, 'online'); writing = true; await sleep(30000); await probe();
  // (b) switched on while running
  await offline(true, 'b'); writing = true; await sleep(30000); await probe(); await sleep(30000);
  console.log('b: website view still open', await siteOpen(pages));
  // (c) off again
  await offline(false, 'c'); writing = true; await sleep(45000); await probe();
  console.log('c: signed in', JSON.stringify(await ev('window.logMonitorApi.authGetStatus().then((s) => s.isAuthenticated)')));
  writing = false; await sleep(3000);
} catch (e) { console.log('STOPPED', e.message); code = 1; fs.writeFileSync(path.join(here, '.out', 'app.log'), log); }
clearInterval(writer);
for (const ph of ['seed', 'switching', 'a', 'online', 'b', 'c']) {
  const rows = new Map();
  for (const g of got.filter((x) => x.phase === ph)) { const k = `${g.what}  [${g.carries || 'nothing about the player'}]`; rows.set(k, (rows.get(k) ?? 0) + 1); }
  console.log(`\n== ${ph}: ${[...rows.values()].reduce((a, b) => a + b, 0)} reached the stand-in`);
  for (const [k, v] of rows) console.log(`  ${v} x ${k}`);
}
const all = logText.map((l) => l.chunk).join('');
console.log('\nGame.log lines, written -> arrived at any time');
for (const [ph, tags] of Object.entries(written)) console.log(`  ${ph}: ${tags.length} written, ${tags.filter((t) => new RegExp(`'${t}'`).test(all)).length} arrived`);
console.log('\napp log:', log.split('\n').filter((l) => /Offline|ERROR|TypeError|Uncaught/.test(l) && !/dbus|DBus|libnotify|definitions|Definitions|npc/i.test(l)).slice(0, 10).map((l) => l.slice(0, 200)).join('\n'));
try { process.kill(-app.pid, 'SIGKILL'); } catch {}
fake.kill(); server.close();
for (const p of fs.readdirSync('/proc').filter((p) => /^\d+$/.test(p))) try { if (Number(p) !== process.pid && fs.readFileSync(`/proc/${p}/environ`, 'utf8').includes(dir)) process.kill(Number(p), 'SIGKILL'); } catch {}
fs.rmSync(dir, { recursive: true, force: true });
process.exit(code);
