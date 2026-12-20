/**
 * The website view's preload (electron/webcontents-view-preload.ts) must load to its last line. A preload that
 * throws leaves a page that looks fine while everything after the throw is missing; 0.3.16 did that for months.
 * Loads the BUILT preload (dist-electron) in a hidden window set up like the view, on a local page, and checks:
 *  - no preload-error, and the preload's last line ran;
 *  - what it gives the page is there (electronAPI, voidlogMap, the renewal answer on fetch);
 *  - the app's sign-in updates reach it (auth-data-updated) without a refresh token;
 *  - its source reads no page-world global (window.electronAPI and the like do not exist in the preload's world).
 *
 *   npm run build && npm run test:preload        (Linux needs a display: xvfb-run -a …)
 */
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const BUILT = path.join(ROOT, 'dist-electron', 'webcontents-view-preload.mjs');
const SOURCE = path.join(ROOT, 'electron', 'webcontents-view-preload.ts');
const LAST_LINE = 'WebContentsViewPreload: ready';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (cond, msg, extra) => {
  console.log(`${cond ? 'ok' : 'not ok'} - ${msg}${!cond && extra !== undefined ? ` (${JSON.stringify(extra)})` : ''}`);
  if (!cond) failures++;
};

function staticChecks() {
  const src = fs.readFileSync(SOURCE, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '');
  const pageGlobals = src.match(/window\s*(as\s+any\s*\)\s*)?(\?\.|\.)\s*(electronAPI|voidlogMap|logMonitorApi|electron)\b/g) ?? [];
  check(pageGlobals.length === 0, 'the preload reads no page-world global', pageGlobals);
  check(!/\(window as any\)/.test(src), 'the preload does not reach into window untyped');
  const last = src.trim().split(/\r?\n/).pop();
  check(/console\.log\(`\$\{MODULE_NAME\}: ready`\);/.test(last), 'the preload ends with its ready line', last);
}

async function main() {
  staticChecks();
  check(fs.existsSync(BUILT), 'the preload is built (npm run build)', BUILT);
  if (!fs.existsSync(BUILT)) return;

  const server = http.createServer((req, res) => {
    if (req.url === '/api/auth/refresh') return res.writeHead(500).end('the real server must not be asked');
    res.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html><title>site</title><p>site</p>');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  let renewals = 0;
  ipcMain.handle('site-login:renew', () => (renewals++, { status: 200, body: { access_token: 'session-valid' } }));
  ipcMain.handle('enhanced-auth:get-data', () => ({ accessToken: null, refreshToken: null, user: null, isAuthenticated: false }));

  const win = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, webSecurity: true, preload: BUILT },
  });
  const errors = [];
  const consoleLines = [];
  win.webContents.on('preload-error', (_e, file, err) => errors.push(`${path.basename(file)}: ${err?.message ?? err}`));
  win.webContents.on('console-message', (e) => consoleLines.push(e.message));
  await win.loadURL(`${origin}/map`);
  await sleep(300);
  const js = (code) => win.webContents.executeJavaScript(code);

  check(errors.length === 0, 'the preload loads without an error', errors);
  check(consoleLines.some((l) => l.includes(LAST_LINE)), 'the preload ran to its last line', consoleLines.slice(-3));
  check(await js(`typeof window.electronAPI?.getAuthData === 'function'`), 'the page has electronAPI');
  check(await js(`typeof window.voidlogMap?.onFrame === 'function'`), 'the page has voidlogMap');

  const renewal = await js(`fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' }).then(async (r) => [r.status, await r.json()])`);
  check(renewals === 1 && renewal[0] === 200 && renewal[1].access_token === 'session-valid', "the app answers the site's renewal", renewal);
  check((await js(`fetch('/other').then((r) => r.status)`)) === 200, 'other requests go to the server as usual');

  const user = { userId: 'u1', username: 'TestPilot' };
  win.webContents.send('auth-data-updated', { accessToken: 'not-a-token', refreshToken: null, user, isAuthenticated: true });
  await sleep(200);
  check((await js(`JSON.parse(localStorage.getItem('auth.user') ?? 'null')?.userId`)) === 'u1', 'a sign-in update reaches the page');
  win.webContents.send('auth-data-updated', { accessToken: null, refreshToken: null, user: null, isAuthenticated: false });
  await sleep(200);
  check((await js(`localStorage.getItem('auth.user')`)) === null, 'a sign-out update clears it');

  // Links between the site's pages stay ordinary links (an old interceptor blocked them).
  await js(`(() => { const a = document.createElement('a'); a.href = '/events'; a.id = 'go'; a.textContent = 'events'; document.body.append(a); })()`);
  const moved = new Promise((r) => win.webContents.once('did-navigate', (_e, url) => r(url)));
  await js(`document.getElementById('go').click()`);
  check((await Promise.race([moved, sleep(3000).then(() => null)])) === `${origin}/events`, 'a link to another page of the site works');
  check(errors.length === 0, 'no preload error on the next page', errors);

  win.destroy();
  server.close();
}

app.whenReady().then(main).then(
  () => {
    console.log(failures ? `${failures} failed` : 'all passed');
    app.exit(failures ? 1 : 0);
  },
  (err) => {
    console.error(err);
    app.exit(1);
  },
);
