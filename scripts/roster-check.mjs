/**
 * The Org and Party tabs in the packaged app, on a throwaway profile against a made-up VOIDLOG server on this PC
 * (development address, port 5324; nothing reaches voidlog.gg):
 *   npm run package:dir && xvfb-run -a node scripts/roster-check.mjs <app executable> <outDir>
 * Checks: All is first and the default, each person once with their orgs, crew of one ship under one panel, one org
 * down hides nobody, the choice survives a restart, a card opens through an org that answers, and nothing is asked
 * while the tab is not shown.
 */
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const exe = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3] ?? 'roster-check');
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);

// --- the made-up server ------------------------------------------------------------------------------
const now = () => new Date().toISOString();
const KEY = 'secret-ship-key';
const who = (id, name, ship, role, health) => ({
  userId: id, username: name, clientId: '', capturedAt: now(), receivedAt: now(), ...(ship ? { shipKey: KEY } : {}),
  snapshot: {
    actor: { vitals: { health: { current: health, max: 100 }, oxygen: { current: 96, max: 100 }, heart_rate: 74 }, state: { locomotion: 'ACTOR_LOCOMOTION_STATE_ON_FOOT', ...(role ? { crew_role: `ACTOR_CREW_ROLE_${role}` } : {}) } },
    ...(ship ? { vehicle: { state: { class_name: 'RSI_Constellation_Andromeda', name: 'RSI_Constellation_Andromeda', health: 0.82, shields: { level: 0.6, faces: [1, 0.7, 0.15, 0.55] } } } } : {}),
  },
});
const boards = {
  TESTORG: () => [who('me', 'Me_Test', false, '', 100), who('u-bo', 'Test_Bo', true, 'TURRET', 46), who('u-dee', 'Test_Dee', false, '', 88)],
  WINGS: () => [who('u-bo', 'Test_Bo', true, 'TURRET', 46), who('u-ava', 'Test_Ava', true, 'PILOT', 100)],
};
const down = new Set();
let asked = [];
const server = http.createServer((req, res) => {
  const p = new URL(req.url, 'http://x').pathname.replace(/^\/api/, '');
  const say = (status, body) => res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' }).end(JSON.stringify(body));
  asked.push(p);
  const tag = p.match(/^\/telemetry\/board\/org\/(\w+)$/)?.[1];
  if (p === '/overlay/my-orgs') return say(200, { orgs: [{ tag: 'TESTORG', name: 'Test Organization' }, { tag: 'WINGS', name: 'Made-up Wings' }] });
  if (tag) return down.has(tag) ? say(503, {}) : say(200, { players: boards[tag]?.() ?? [], timeline: [] });
  if (p === '/overlay/party/me') return say(200, { party: null });
  return say(404, {});
});
await new Promise((r, no) => server.once('error', () => no(new Error('port 5324 is in use'))).listen(5324, '127.0.0.1', r));

// --- the app -------------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-roster-'));
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: true, telemetryShare: false }));
let app, port, log = '', all = '';
const until = async (what, fn, ms = 45_000) => {
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const start = async () => {
  log = '';
  app = spawn(exe, ['--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9', VOIDLOG_TELEMETRY_ADDRESS: '127.0.0.1:9' } });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => ((log += d), (all += d)));
  port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
};
const quit = async () => {
  const gone = new Promise((r) => app.once('exit', r));
  app.kill('SIGTERM');
  await Promise.race([gone, sleep(8000)]);
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  await sleep(500);
};
const done = async () => {
  await quit().catch(() => {});
  server.close();
  server.closeAllConnections();
  fs.writeFileSync(path.join(out, 'app.log'), all);
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
};
process.on('uncaughtException', (e) => (console.error(e.message), failed++, done()));
const attach = async (re) => {
  const t = await until(`window ${re}`, async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).find((x) => re.test(x.url)));
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const wait = new Map();
  ws.on('message', (m) => { const d = JSON.parse(m); wait.get(d.id)?.(d); });
  const call = (method, params = {}) => new Promise((r) => (wait.set(++id, r), ws.send(JSON.stringify({ id, method, params }))));
  return {
    eval: async (e) => { const r = (await call('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true, userGesture: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; },
    shot: async (name) => fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from((await call('Page.captureScreenshot', { format: 'png' })).result.data, 'base64')),
  };
};
const jwt = ['{"alg":"none"}', JSON.stringify({ sub: 'me', userId: 'me', username: 'Me_Test', exp: Math.floor(Date.now() / 1000) + 86_400 }), 'x'].map((s) => Buffer.from(s).toString('base64url')).join('.');
const open = async () => {
  const feed = await attach(/dist\/index\.html/);
  await until('Telemetry button', () => feed.eval(`!!document.querySelector('.tb')`));
  await feed.eval(`window.logMonitorApi.authStoreTokens({ accessToken: '${jwt}', refreshToken: 'r', user: { userId: 'me', username: 'Me_Test', roles: ['user'] } })`);
  await feed.eval(`document.querySelector('.tb').click()`);
  const page = await attach(/web-content\.html/);
  await until('tabs', () => page.eval(`!!document.querySelector('.tlp')`));
  return page;
};
const tab = (page, name) => page.eval(`[...document.querySelectorAll('.tlp button')].find((b) => b.textContent.trim() === '${name}').click()`);
const seen = (page) => page.eval(`({
  orgs: [...document.querySelectorAll('.orgs button')].map((b) => b.textContent + (b.classList.contains('on') ? '*' : '')).join(' '),
  ships: [...document.querySelectorAll('[data-test=roster-ship]')].map((s) => s.querySelector('.model').textContent + ': ' + [...s.querySelectorAll('[data-test=roster-crew]')].map((c) => c.querySelector('b').textContent + ' ' + c.querySelector('.seat').textContent + ' ' + [...c.querySelectorAll('.org')].map((o) => o.textContent).join('+')).join(', ')).join(' | '),
  foot: [...document.querySelectorAll('[data-test=roster-card]')].map((c) => c.querySelector('b').textContent).join(', '),
  missing: document.querySelector('[data-test=roster-missing]')?.textContent ?? '', msg: document.querySelector('[data-test=roster-empty]')?.textContent ?? '' })`);

await start();
let page = await open();
// The feed's "who can I open" list (page-people.ts) reads each board once; the Org tab must not poll before it is shown.
await sleep(1500);
asked = [];
await sleep(7000);
check('no board is polled before the tab is shown', !asked.some((p) => p.startsWith('/telemetry/board')), asked.join());
await tab(page, 'Org');
await until('people', async () => (await seen(page)).ships);
await sleep(1500);
let s = await seen(page);
check('All is first and chosen', s.orgs === 'All* TESTORG WINGS', s.orgs);
check('one ship panel with its crew, pilot first, each once with their orgs', s.ships === 'Constellation Andromeda: Test_Ava Pilot WINGS, Test_Bo Turret TESTORG+WINGS', s.ships);
check('people on foot have a card; you do not', s.foot === 'Test_Dee', s.foot);
await page.shot('org-all');
down.add('TESTORG');
await until('the failed org is named', async () => /TESTORG/.test((await seen(page)).missing), 12_000);
s = await seen(page);
check('one org down hides nobody', /Test_Ava/.test(s.ships) && s.foot === 'Test_Dee', JSON.stringify(s));
await page.shot('org-one-down');
await page.eval(`[...document.querySelectorAll('[data-test=roster-crew]')].find((c) => /Test_Bo/.test(c.textContent)).click()`);
asked = [];
check('opens through the org that answers', await until('their telemetry', async () => asked.some((p) => p === '/telemetry/board/org/WINGS') && page.eval(`/Test_Bo/.test(document.querySelector('.tlp').innerText)`), 12_000).catch(() => false), asked.join());
await page.shot('person');
down.clear();
await tab(page, 'Party');
await until('party text', async () => (await seen(page)).msg);
check('the party tab says how to fill it', /^Join a party in game with someone who uses VOIDLOG and they show up here/.test((await seen(page)).msg), (await seen(page)).msg);
await page.shot('party-empty');
await tab(page, 'Org');
await until('orgs', () => page.eval(`document.querySelectorAll('.orgs button').length === 3`));
await page.eval(`[...document.querySelectorAll('.orgs button')].find((b) => b.textContent === 'WINGS').click()`);
await until('WINGS', async () => (await seen(page)).orgs === 'All TESTORG WINGS*' && (await seen(page)).ships);
await sleep(1500);
await quit();
await start();
page = await open();
await tab(page, 'Org').catch(() => {});
await until('people again', async () => (await seen(page)).ships);
check('the choice is remembered after a restart', (await seen(page)).orgs === 'All TESTORG WINGS*', (await seen(page)).orgs);
await tab(page, 'Pilot');
await sleep(1000);
asked = [];
await sleep(7000);
check('nothing is asked while the tab is not shown', !asked.some((p) => /board|party\/me/.test(p)), asked.join());
check('no ship key, name or org in the log', ![KEY, 'Test_Ava', 'Test_Bo', 'WINGS'].some((x) => all.includes(x)), [KEY, 'Test_Ava', 'Test_Bo', 'WINGS'].filter((x) => all.includes(x)).join());
await done();
