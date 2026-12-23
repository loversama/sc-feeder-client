/**
 * The in-game party (server #141) in the packaged app, against a made-up VOIDLOG server on this PC (development
 * address, port 5324; nothing reaches voidlog.gg). Run it in its own network namespace if 5324 is taken:
 *   npm run package:dir && unshare -r -n sh -c "ip link set lo up; xvfb-run -a node scripts/game-party-check.mjs <app> <outDir>"
 * Checks: the overlay subscribes again on overlay_party_available and shows the in-game party; the party panel has
 * no code, owner or member buttons, and "Hide from VOIDLOG" leaves it; the Sharing switch saves gameParty.
 * The line about party sharing shows once, tells the server only when it was on screen, and nothing else is saved.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const exe = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3] ?? 'game-party-check');
fs.mkdirSync(out, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` ${extra}`}`), ok || failed++);

// --- the made-up server: the socket namespace of test/telemetry/fake-voidlog-server.ts plus the sharing route ---
const fakeJs = path.join(root, 'test/telemetry/.out/fake-voidlog-server.mjs');
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), ['test/telemetry/fake-voidlog-server.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${fakeJs}`, '--log-level=warning'], { cwd: root });
const { FakeVoidlogServer, makeToken } = await import(fakeJs);
const server = new FakeVoidlogServer();
const GAME = { id: 'g1', name: 'In-game party', source: 'game', ownerId: '', max: 10, members: [{ userId: 'm-me', name: 'Me_Test' }, { userId: 'm-ava', name: 'Test_Ava' }, { userId: 'm-bo', name: 'Test_Bo' }] };
let inGame = false;
const subscribes = [];
const partyCalls = [];
server.handlers.set('overlay_orgs', () => ({ ok: true, orgs: [] }));
server.handlers.set('bodycam_get', () => ({ ok: true, enabled: true, availableOrgs: [] })); // the Sharing page waits for it
server.handlers.set('overlay_subscribe', (d) => {
  subscribes.push(d);
  if (d?.scope !== 'party') return { ok: false, error: 'no-access' };
  if (!inGame) return { ok: false, error: 'no-party' };
  return { ok: true, source: { scope: 'party', id: 'g1', label: 'In-game party' }, selfId: 'm-me', roster: { scope: 'party', id: 'g1', generatedAt: new Date().toISOString(), members: GAME.members.map((m) => ({ ...m, status: 'foot', health: 90, o2: 100, shipKey: null })), ships: [] }, layout: null, party: { ...GAME, selfId: 'm-me', isOwner: false } };
});
server.handlers.set('overlay_party', (d) => {
  partyCalls.push(d?.action);
  if (d?.action === 'leave') { inGame = false; return { ok: true }; }
  if (d?.action === 'get') return inGame ? { ok: true, party: { ...GAME, selfId: 'm-me', isOwner: false } } : { ok: true, party: null };
  return { ok: false, code: 'not-owner', error: 'This is your in-game party: change it in the game' };
});
// VARIANT: 'new' (never chose), 'saved' (a choice is stored), 'old' (server without the call), 'decline' (Don't share).
// With partyAllNoticeDue: 'all-new' (never chose, Don't share after the line counted), 'all-more' (chose before, Don't share at once).
const VARIANT = process.env.VARIANT ?? 'new';
const ALL = VARIANT.startsWith('all-');
const sharing = { ...(VARIANT === 'old' ? {} : { partyNoticeDue: VARIANT !== 'saved' }), gameParty: true, availableOrgs: [], telemetry: { orgs: [], party: true, all: false }, location: { orgs: [], party: false }, contracts: { orgs: [], party: false }, status: { orgs: [], party: true }, spending: { orgs: [], party: false }, bodycam: { enabled: false, orgs: [], allowLive: false, party: false, partyLive: false } };
if (ALL) Object.assign(sharing, { partyNoticeDue: VARIANT === 'all-new', partyAllNoticeDue: true });
let noticeShown = 0;
// 'all-new': the first answer to "Don't share" fails on the server, so it has to be sent again
let failDecline = VARIANT === 'all-new' ? 1 : 0;
const notices = [];
const KINDS = ['location', 'contracts', 'spending'];
const puts = [];
const seen = [];
server.onHttp = (req, res) => {
  const p = new URL(req.url, 'http://x').pathname;
  seen.push(`${req.method} ${p}`);
  const say = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  if (p === '/api/activity/me/sharing' && req.method === 'GET') return say(200, sharing);
  if (p === '/api/activity/me/sharing' && req.method === 'PUT') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => { const patch = JSON.parse(body || '{}'); puts.push(patch); for (const [k, v] of Object.entries(patch)) sharing[k] = typeof v === 'object' ? { ...sharing[k], ...v } : v; say(200, sharing); });
    return;
  }
  if (p === '/api/activity/me/sharing/party-notice' && req.method === 'POST') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const b = JSON.parse(body || '{}');
      if (b.decline && failDecline) return failDecline--, say(500, {});
      notices.push(b);
      noticeShown++;
      sharing.partyNoticeDue = false;
      if (b.partyAll) { sharing.partyAllNoticeDue = false; for (const k of KINDS) sharing[k] = { orgs: [], party: !b.decline }; }
      say(200, sharing);
    });
    return;
  }
  say(404, {});
};
await server.start(5324);

const snapshots = [];
server.handlers.set('party_snapshot', (d) => (snapshots.push(d), { ok: true }));
// A game that is already running (a made-up process with its name) and a Game.log with made-up party lines.
const game = process.platform === 'linux' ? spawn('bash', ['-c', 'exec -a "C:\\\\Made Up\\\\StarCitizen.exe" sleep 120'], { stdio: 'ignore' }) : null;

// --- the app -------------------------------------------------------------------------------------------
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-gparty-'));
const gameLog = path.join(profile, 'Game.log');
const PARTY_LINE = '<2026-01-01T10:00:00.000Z> [Notice] <CPartyMarkerComponent RWES> Streamed in party marker id 5. TrackedEntityId: 222';
fs.writeFileSync(gameLog, `<2026-01-01T10:00:00.000Z> [Notice] <Made Up> nothing to see\n${PARTY_LINE}\n`);
fs.writeFileSync(path.join(profile, 'config.json'), JSON.stringify({ guestModePreference: true, telemetryEnabled: false, logFilePath: gameLog }));
let port, log = '';
const app = spawn(exe, ['--no-sandbox', '--disable-gpu', `--user-data-dir=${profile}`, '--remote-debugging-port=0'], { detached: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:9', VOIDLOG_TELEMETRY_ADDRESS: '127.0.0.1:9' } });
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const until = async (what, fn, ms = 30_000) => {
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
const done = async () => {
  try { process.kill(-app.pid, 'SIGKILL'); } catch { /* gone */ }
  game?.kill();
  await server.stop();
  fs.writeFileSync(path.join(out, 'app.log'), log);
  fs.rmSync(profile, { recursive: true, force: true });
  console.log(failed ? `${failed} failed` : 'all passed');
  process.exit(failed ? 1 : 0);
};
process.on('uncaughtException', (e) => (console.error(e.message), failed++, done()));
port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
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

const feed = await attach(/dist\/index\.html/);
await until('bridge', () => feed.eval(`!!window.logMonitorApi`));
const token = makeToken('me', Date.now() + 86_400_000);
await feed.eval(`window.logMonitorApi.authStoreTokens({ accessToken: '${token}', refreshToken: 'r', user: { userId: 'me', username: 'Me_Test', roles: ['user'] } })`);
// no source picked: the overlay follows the party by itself
await feed.eval(`window.logMonitorApi.invoke('party-overlay:set-settings', { partyOverlayEnabled: true })`);
if (game) {
  await until('party lines', () => snapshots.length > 0, 20_000).catch(() => null);
  check('a game already running: the party lines of Game.log are sent once, nothing else in them', snapshots.length === 1 && JSON.stringify(snapshots[0].lines) === JSON.stringify([PARTY_LINE]), JSON.stringify(snapshots));
}
const status = () => feed.eval(`window.logMonitorApi.invoke('party-overlay:status')`);
await sleep(3000);
check('not in a party: no line about party sharing', !(await feed.eval(`!!document.querySelector('[data-test=party-notice]')`)) && noticeShown === 0);
const before = subscribes.length;
inGame = true;
server.emitAll('overlay_party_available', { id: 'g1', source: 'game' });
const st = await until('in-game party shown', async () => { const s = await status(); return s?.status === 'live' && s.party?.source === 'game' && s; }, 15_000).catch(() => null);
check('overlay_party_available: subscribed again and shows the in-game party', !!st && subscribes.length === before + 1 && subscribes.at(-1)?.scope === 'party', JSON.stringify({ n: subscribes.length - before, st: st?.status }));
if (VARIANT === 'saved' || VARIANT === 'old') {
  await sleep(8000);
  check(`${VARIANT}: no line, the server is told nothing, nothing saved`, !(await feed.eval(`!!document.querySelector('[data-test=party-notice]')`)) && noticeShown === 0 && puts.length === 0, `${noticeShown} ${JSON.stringify(puts)}`);
  await done();
}
await until('the line', () => feed.eval(`!!document.querySelector('[data-test=party-notice]')`), 10_000);
if (VARIANT === 'decline') {
  await feed.shot('feed-party-notice');
  await feed.eval(`document.querySelector('[data-test=party-notice-decline]').click()`);
  await until('saved', () => puts.length > 0, 8000);
  await sleep(7000);
  const text = await feed.eval(`document.querySelector('[data-test=party-notice]').innerText`);
  check("Don't share: nothing for the party, live telemetry too, no org named", JSON.stringify(puts) === '[{"location":{"party":false},"contracts":{"party":false},"status":{"party":false},"telemetry":{"party":false},"gear":{"orgs":[],"party":false}}]', JSON.stringify(puts));
  check("Don't share: says sharing is off, and the server is never told the line was shown", /Sharing with your party is off, and your orgs do not see your gear\./.test(text) && noticeShown === 0, `${noticeShown} ${text}`);
  await feed.shot('feed-party-declined');
  await done();
}
if (ALL) {
  const text = () => feed.eval(`document.querySelector('[data-test=party-notice] p').innerText`);
  const want = VARIANT === 'all-new' ? 'Your party can see your health, ship, location, contracts, spending, gear and injuries.' : 'Your party can now also see your location, contracts and spending.';
  check(`${VARIANT}: the line`, (await text()).startsWith(want), await text());
  await feed.shot('feed-party-notice');
  await feed.eval(`window.logMonitorApi.openSettingsWindow()`);
  const settings = await attach(/settings\.html/);
  await until('settings', () => settings.eval(`!!document.querySelector('[data-test=cat-sharing]')`));
  await settings.eval(`document.querySelector('[data-test=cat-sharing]').click()`);
  // My party, the columns location, contracts and spending
  const boxes = () => settings.eval(`['location', 'contracts', 'spending'].map((c) => { const i = [...document.querySelectorAll('[data-anchor=sharing] thead th')].findIndex((t) => t.dataset.col === c); const tr = [...document.querySelectorAll('[data-anchor=sharing] tbody tr')].find((r) => r.querySelector('th').innerText.trim() === 'My party'); return tr?.children[i]?.querySelector('.el-checkbox')?.classList.contains('is-checked') ? '+' : '-'; }).join('')`);
  await until('grid', () => settings.eval(`!!document.querySelector('[data-anchor=sharing] tbody tr')`), 15_000);
  if (VARIANT === 'all-new') {
    check('before it counts the boxes are empty', (await boxes()) === '---' && notices.length === 0, `${await boxes()} ${JSON.stringify(notices)}`);
    await until('server told', () => notices.length > 0, 12_000);
    check('seen: the server is told { partyAll: true }', JSON.stringify(notices) === '[{"partyAll":true}]', JSON.stringify(notices));
    await until('boxes ticked', async () => (await boxes()) === '+++', 5000).catch(() => null);
    check('and the open Sharing page shows it at once', (await boxes()) === '+++', await boxes());
    await settings.shot('settings-after-line');
  }
  await feed.eval(`document.querySelector('[data-test=party-notice-decline]').click()`);
  await until('answered', async () => /Nothing (new )?is shared/.test(await text()), 8000);
  const answer = { partyAll: true, decline: true };
  check("Don't share: the server is told it was declined", JSON.stringify(notices.at(-1)) === JSON.stringify(answer), JSON.stringify(notices));
  if (VARIANT === 'all-new') {
    check('and the whole party is off, purchases too', puts.length === 1 && ['location', 'contracts', 'status', 'telemetry', 'spending'].every((k) => puts[0][k]?.party === false) && !puts[0].gear, JSON.stringify(puts));
    check('says nothing is shared, and names no orgs', (await text()).startsWith('Nothing is shared with your party.'), await text());
  } else {
    await sleep(7000);
    check('and nothing else is saved or told: what was shared stays', puts.length === 0 && notices.length === 1, `${JSON.stringify(puts)} ${JSON.stringify(notices)}`);
    check('says nothing new is shared', (await text()).startsWith('Nothing new is shared with your party.'), await text());
  }
  await until('boxes empty', async () => (await boxes()) === '---', 5000).catch(() => null);
  check('the Sharing page shows nothing new', (await boxes()) === '---', await boxes());
  await feed.shot('feed-party-declined');
  await done();
}
check('not told before the line was on screen for a while', noticeShown === 0, String(noticeShown));
await until('server told', () => noticeShown > 0, 12_000);
await feed.shot('feed-party-notice');
await feed.eval(`document.querySelector('[data-test=party-notice-ok]').click()`);
server.emitAll('overlay_party_available', { id: 'g1', source: 'game' });
await sleep(1500);
check('the line shows once and the server hears it once', noticeShown === 1 && !(await feed.eval(`!!document.querySelector('[data-test=party-notice]')`)), String(noticeShown));
check('showing it saves no sharing choice', puts.length === 0, JSON.stringify(puts));

await feed.eval(`window.logMonitorApi.openSettingsWindow()`);
const settings = await attach(/settings\.html/);
await until('settings', () => settings.eval(`!!document.querySelector('nav button')`));
await settings.eval(`document.querySelector('[data-test=cat-telemetry]')?.click()`);
await until('party panel', () => settings.eval(`!!document.querySelector('.party-box')`), 15_000);
await settings.eval(`document.querySelector('.party-box').scrollIntoView({ block: 'center' })`);
const box = await settings.eval(`document.querySelector('.party-box').innerText`);
check('the panel names the in-game party and its members', /In-game party · 3\/10/.test(box) && /Test_Ava/.test(box), box);
check('no invite code, owner tag or member buttons', !/invite code|Owner|Make owner|Remove|Leave\b/i.test(box), box);
await sleep(400);
await settings.shot('settings-in-game-party');
await settings.eval(`document.querySelector('[data-test=hide-game-party]').click()`);
await until('left', () => partyCalls.includes('leave'), 8000);
await until('panel gone', () => settings.eval(`!document.querySelector('.party-box')`), 10_000);
check('"Hide from VOIDLOG" leaves the in-game party', true);
await sleep(600);
await settings.shot('settings-after-hide');

await settings.eval(`document.querySelector('[data-test=cat-sharing]').click()`);
await until('switch', () => settings.eval(`!!document.querySelector('[data-test=game-party] .el-switch')`), 15_000).catch(async (e) => {
  await settings.shot('settings-sharing-missing');
  console.log('sharing page says:', (await settings.eval(`document.querySelector('[data-anchor=sharing]')?.innerText ?? document.querySelector('main')?.innerText ?? ''`)).slice(0, 400));
  console.log('server saw:', JSON.stringify(seen.slice(-8)));
  throw e;
});
await settings.eval(`document.querySelector('[data-test=game-party]').scrollIntoView({ block: 'center' })`);
check('the switch shows on, as the server says', await settings.eval(`document.querySelector('[data-test=game-party] .el-switch').classList.contains('is-checked')`));
await settings.eval(`document.querySelector('[data-test=game-party] .el-switch').click()`);
await until('saved', () => puts.length > 0, 8000);
check('off saves exactly { gameParty: false }', JSON.stringify(puts) === '[{"gameParty":false}]', JSON.stringify(puts));
await sleep(500);
check('and shows off', await settings.eval(`!document.querySelector('[data-test=game-party] .el-switch').classList.contains('is-checked')`));
await settings.shot('settings-sharing-off');
check('no token or member id in the log', !log.includes(token) && !/m-ava|m-bo/.test(log));
await done();
