/**
 * Two windows, account / org / party switching and doubled events in the BUILT app on a throwaway profile, against a
 * made-up server on this PC (port 5324; nothing reaches voidlog.gg).
 *
 *   npm run build, then: unshare -r -n sh -c "ip link set lo up; xvfb-run -a node scripts/account-windows-check.mjs"
 *
 * One start of the app, one try. Prints ok / FAIL per step and, on FAIL, the window's text (made-up names only).
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (name, ok, extra = '') => (console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` :: ${String(extra).replace(/\s+/g, ' ').slice(0, 300)}`}`), ok || failed++);

// --- the made-up server ------------------------------------------------------------------------------
const fakeJs = path.join(root, 'test/telemetry/.out/fake-voidlog-server.mjs');
execFileSync(path.join(root, 'node_modules/.bin/esbuild'), ['test/telemetry/fake-voidlog-server.ts', '--bundle', '--platform=node', '--format=esm', '--packages=external', `--outfile=${fakeJs}`, '--log-level=warning'], { cwd: root });
const { FakeVoidlogServer, makeToken } = await import(fakeJs);
const server = new FakeVoidlogServer();
// two orgs each: with one, the tab names none
const ORGS = { A: ['TESTA', 'TESTC'], B: ['TESTB', 'TESTD'] };
let party = true;
const subOf = (token) => {
  try {
    return JSON.parse(Buffer.from(String(token).split('.')[1], 'base64url').toString()).sub;
  } catch {
    return null;
  }
};
const accountOf = (req) => subOf(req.headers.authorization);
// Like the real server's, the refresh token is a token that names the account: the app keeps choices by it.
const refreshToken = (id) => makeToken(id, Date.now() + 86_400_000);
const member = (name) => ({ userId: name, name, status: 'foot', health: 100, o2: 100, shipKey: null });
const roster = (scope, id, names) => ({ scope, id, generatedAt: new Date().toISOString(), ships: [], members: names.map(member) });
server.onHttp = (req, res) => {
  const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
  const url = new URL(req.url, 'http://x').pathname;
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', () => {
    if (url === '/api/auth/refresh') {
      let who = null;
      try { who = subOf(JSON.parse(body).refreshToken); } catch { /* none */ }
      return who ? send(200, { access_token: makeToken(who, Date.now() + 3600_000), refresh_token: refreshToken(who), user: { id: who, username: `Pilot${who}`, roles: ['user'] } }) : send(401, { message: 'no' });
    }
    if (url === '/api/auth/logout') return send(200, {});
    if (url === '/api/auth/register-guest') return send(200, { guestToken: makeToken('guest', Date.now() + 3600_000) });
    const who = accountOf(req);
    const orgs = ORGS[who] ?? [];
    if (url === '/api/overlay/my-orgs') return orgs.length ? send(200, { orgs: orgs.map((tag) => ({ tag, name: tag })) }) : send(401, {});
    const org = /^\/api\/telemetry\/board\/org\/([A-Z]+)$/.exec(url)?.[1];
    if (org) return orgs.includes(org) ? send(200, roster('org', org, [`Test_${org}_Ava`])) : send(403, {});
    if (url === '/api/telemetry/board/party') return send(200, roster('party', 'P', party && who ? [`Test_Party_${who}`] : []));
    if (url === '/api/overlay/party/me') return send(200, { party: null });
    return send(404, {});
  });
};
// The Party tab asks over the second socket.
server.handlers.set('subscribe_party_board', (_data, token) => {
  const who = subOf(token);
  return party && ORGS[who] ? { ok: true, selfId: who, roster: { id: 'p', members: [member(`Test_Party_${who}`)], ships: [] } } : { ok: false, error: 'no-party' };
});
await server.start(5324);
const pinger = setInterval(() => server.ping(), 20_000);

// --- the app -----------------------------------------------------------------------------------------
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-windows-'));
const gameLog = path.join(dir, 'Game.log');
fs.writeFileSync(gameLog, '');
fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, logFilePath: gameLog }));
let log = '';
const app = spawn('prlimit', ['--core=1:1', createRequire(import.meta.url)('electron'), '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1', VOIDLOG_WEB_URL: 'http://127.0.0.1:1' }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
const end = () => {
  clearInterval(pinger);
  try { process.kill(-app.pid, 'SIGKILL'); } catch {}
  fs.rmSync(dir, { recursive: true, force: true });
};
process.on('uncaughtException', (e) => { console.error(e.message, log.slice(-1500)); end(); process.exit(1); });

const until = async (what, fn, ms = 30_000) => {
  for (const stop = Date.now() + ms; ; await sleep(200)) {
    const v = await Promise.resolve(fn()).catch(() => null);
    if (v) return v;
    if (Date.now() > stop) throw new Error(`timed out: ${what}`);
  }
};
const port = await until('devtools', () => log.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)/)?.[1]);
const pages = async () => (await fetch(`http://127.0.0.1:${port}/json`).then((r) => r.json())).filter((p) => p.type === 'page');
const run = async (page, expression) => {
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.on('open', r));
  const v = await new Promise((r) => (ws.on('message', (m) => { const d = JSON.parse(m); if (d.id === 1) r(d.result?.result?.value); }), ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }))));
  ws.close();
  return v;
};
const find = (re, not) => until(String(re), async () => (await pages()).find((p) => re.test(p.url) && p.id !== not?.id));
const text = (page) => run(page, 'document.body.innerText');
/** The window's text holds every `has` and none of `not`. */
const shows = async (name, page, has, not = []) => {
  let last = '';
  const ok = await until(name, async () => {
    last = await text(page);
    // names are drawn in capitals, and innerText says them as drawn
    const seen = last.toUpperCase();
    return has.every((s) => seen.includes(s.toUpperCase())) && not.every((s) => !seen.includes(s.toUpperCase()));
  }, 25_000).catch(() => false);
  check(name, ok, last);
};

const feed = await find(/dist\/index\.html/);
/** A sign-in that did not take makes every later step meaningless: it is checked, not assumed. */
const signIn = async (id) => {
  const r = await run(feed, `window.logMonitorApi.authStoreTokens(${JSON.stringify({ accessToken: makeToken(id, Date.now() + 3600_000), refreshToken: refreshToken(id), user: { userId: id, username: `Pilot${id}`, roles: ['user'] } })})`);
  check(`signed in as ${id}`, r?.success === true, JSON.stringify(r));
};
const signOut = () => run(feed, 'window.logMonitorApi.authLogout()');

// The start as a guest clears every sign-in when it is done: signing in before that would be undone.
await until('the start as a guest', () => log.includes('Guest mode preference set and remembered'));
await until('the feed page', () => run(feed, '!!window.logMonitorApi?.authStoreTokens && !!window.voidlogTelemetry'));
await signIn('A');
await run(feed, 'window.voidlogTelemetry.open(null)');
const main = await find(/web-content\.html/);
const tab = async (page, view, key) => {
  await run(page, `localStorage.setItem(${JSON.stringify(key)}, ${JSON.stringify(view)}); location.reload()`);
  await sleep(2500);
};
await tab(main, 'org', 'telemetry.view');
await run(main, 'window.voidlogTelemetry.popout()');
const second = await find(/web-content\.html|telemetry/, main);
await tab(second, 'org', 'telemetry.view.window');

// --- two windows, A -> signed out -> B -> A ----------------------------------------------------------
await shows('first window shows the orgs of A', main, ['TESTA']);
await shows('second window shows the orgs of A', second, ['TESTA']);
const hide = (page) => run(page, `document.querySelector('[data-test=ov-hide-me]')?.click(), true`);
const hidden = (page) => run(page, `document.querySelector('[data-test=ov-hide-me]')?.checked ?? null`);
await hide(main);
check('A ticks "Hide me"', (await hidden(main)) === true, await hidden(main));
await signOut();
await shows('signed out: nothing of A in the first window', main, [], ['TESTA', 'TESTC']);
await shows('signed out: nothing of A in the second window', second, [], ['TESTA', 'TESTC']);
await signIn('B');
await shows('B in the first window', main, ['TESTB'], ['TESTA']);
await shows('B in the second window', second, ['TESTB'], ['TESTA']);
check('B does not get A\'s "Hide me"', (await hidden(main)) === false, await hidden(main));
await signOut();
await signIn('A');
await shows('A again', main, ['TESTA'], ['TESTB']);
check('A gets "Hide me" back', (await hidden(main)) === true, await hidden(main));

// --- party switching ---------------------------------------------------------------------------------
await tab(main, 'party', 'telemetry.view');
await shows('party: the member is there', main, ['Test_Party_A']);
party = false;
server.emitFrontend('overlay_party', null);
await shows('party left: the member is gone', main, [], ['Test_Party_A']);
party = true;
server.emitFrontend('overlay_party_available', {});
await shows('party joined again', main, ['Test_Party_A']);

// --- doubled events ----------------------------------------------------------------------------------
const death = { id: '11111111-1111-4111-8111-111111111111', type: 'player_kill', timestamp: new Date().toISOString(), data: { killers: ['Test_Bo'], victims: ['Test_Ava'], location: 'Test Outpost', gameMode: 'PU', playerHandle: 'Test_Ava' } };
const rows = () => run(feed, `document.body.innerText.toUpperCase().split('TEST_BO').length - 1`);
server.emitAll('processed_event', death);
await until('the event', rows, 15_000).catch(() => 0);
const once = await rows();
check('a server event shows', once > 0, await text(feed));
server.emitAll('processed_event', death);
server.emitAll('shared_event', { event: death, via: { type: 'party' } });
server.emitAll('processed_event', { ...death, id: '22222222-2222-4222-8222-222222222222' });
await sleep(4000);
check('the same moment again (same id, shared, other id) is not a second row', (await rows()) === once, `${once} -> ${await rows()}`);

end();
await server.stop();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
