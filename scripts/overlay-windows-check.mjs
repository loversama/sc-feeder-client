/**
 * The overlay windows of the built app: switched off means the window is gone within a second, also switched off and on
 * quickly, by the hotkey and after a restart; on every screen picked by hand the window stands inside that screen.
 *
 *   npm run build
 *   node scripts/overlay-windows-check.mjs
 *
 * Own profile, guest, no game needed ("show without the game"). Nothing is clicked or typed.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { WebSocket } from 'ws';

const root = path.resolve(import.meta.dirname, '..');
const win32 = process.platform === 'win32';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (what, fn, ms = 40_000) => {
  for (const end = Date.now() + ms; ; await sleep(150)) {
    const v = await Promise.resolve().then(fn).catch(() => undefined);
    if (v) return v;
    if (Date.now() > end) throw new Error(`timed out: ${what}`);
  }
};
let failed = 0;
const check = (ok, what, extra = '') => {
  console.log(`${ok ? 'ok' : 'not ok'} - ${what}${extra ? ` (${extra})` : ''}`);
  if (!ok) failed++;
};
const PARTY = 'party-overlay.html', DEBUG = '/overlay.html';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vl-overlays-'));
const config = (more) => fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ whatsNewSeen: '999.0.0', guestModePreference: true, telemetryEnabled: false, overlayAlwaysShow: true, ...more }));

async function start() {
  let log = '';
  const app = spawn(createRequire(import.meta.url)('electron'), ['--inspect=0', '.', '--no-sandbox', '--disable-gpu', `--user-data-dir=${dir}`], { cwd: root, env: { ...process.env, NODE_ENV: 'development', CI: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const s of [app.stdout, app.stderr]) s.on('data', (d) => (log += d));
  const ws = new WebSocket(await until('main inspector', () => log.match(/Debugger listening on (ws:\S+)/)?.[1]));
  await new Promise((r) => ws.on('open', r));
  let id = 0;
  const waiting = new Map();
  ws.on('message', (m) => { const d = JSON.parse(m); waiting.get(d.id)?.(d.result); waiting.delete(d.id); });
  const main = async (expression) => {
    const r = await new Promise((done) => { waiting.set(++id, done); ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } })); });
    if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? 'main process error');
    return r?.result?.value;
  };
  await sleep(4000); // the app has loaded: asked earlier, 'electron' can be the wrong thing
  const E = `(globalThis.__vl ?? ((m) => (typeof m?.BrowserWindow?.getAllWindows === 'function' ? (globalThis.__vl = m) : m))(process.getBuiltinModule('node:module').createRequire(process.execPath + '.' + Math.random() + '/x.js')('electron')))`;
  await until('the app', () => main(`${E}.BrowserWindow.getAllWindows().length > 0 && ${E}.ipcMain._invokeHandlers.has('party-overlay:set-settings')`));
  const call = (channel, arg) => main(`Promise.resolve(${E}.ipcMain._invokeHandlers.get(${JSON.stringify(channel)})({}, ${JSON.stringify(arg) ?? 'undefined'})).then(() => true)`);
  const windows = (part) => main(`${E}.BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed() && w.webContents.getURL().includes(${JSON.stringify(part)})).map((w) => ({ visible: w.isVisible(), b: w.getBounds() }))`);
  const stop = async () => { ws.close(); app.kill(); await sleep(1500); };
  return { main, call, windows, stop, E };
}

const gone = async (app, part, what) => {
  await sleep(1000);
  const left = await app.windows(part);
  check(left.length === 0, what, left.length ? `${left.length} left` : '');
};
const up = async (app, part, what) => {
  const shown = await until(what, async () => { const w = await app.windows(part); return w.length === 1 && w[0].visible && w; }, 10_000).catch(() => null);
  check(!!shown, what, shown ? '' : JSON.stringify(await app.windows(part)));
  return shown?.[0];
};

const noneAfterStart = async (when) => {
  const app = await start();
  await sleep(6000);
  for (const [part, name] of [[PARTY, 'party / org'], [DEBUG, 'event'], ['compass.html', 'compass']]) check((await app.windows(part)).length === 0, `${when}: no ${name} window`);
  await app.stop();
};

try {
  config({ overlayEnabled: true, partyOverlayEnabled: true, partyOverlayPartyEnabled: true });
  let app = await start();
  await up(app, PARTY, 'org overlay up');
  await up(app, DEBUG, 'event overlay up');

  await app.call('party-overlay:set-settings', { partyOverlayEnabled: false, partyOverlayPartyEnabled: false });
  await gone(app, PARTY, 'both switched off: its window is gone within a second');
  await app.call('telemetry:set-settings', { overlayEnabled: false });
  await gone(app, DEBUG, 'event overlay switched off: gone');

  for (let i = 0; i < 6; i++) {
    await app.call('party-overlay:set-settings', { partyOverlayEnabled: i % 2 === 0 });
    await app.call('telemetry:set-settings', { overlayEnabled: i % 2 === 0 });
  }
  await gone(app, PARTY, 'on and off six times at once: nothing left');
  await gone(app, DEBUG, 'on and off six times at once: no event overlay left');
  await app.call('party-overlay:set-settings', { partyOverlayEnabled: true });
  await up(app, PARTY, 'and on again: exactly one window');

  await app.call('party-overlay:toggle');
  await gone(app, PARTY, 'hidden by the hotkey: gone');
  await app.call('party-overlay:toggle');
  await up(app, PARTY, 'hotkey again: back');

  const screens = await app.main(`${app.E}.screen.getAllDisplays().map((d) => ({ id: d.id, scale: d.scaleFactor, b: d.bounds }))`);
  console.log(`# screens: ${screens.map((s) => `${s.b.width}x${s.b.height} at ${s.scale * 100} %`).join(', ')}`);
  for (const [i, s] of screens.entries()) {
    await app.call('party-overlay:set-settings', { partyOverlayDisplayId: s.id });
    await sleep(800);
    const [w] = await app.windows(PARTY);
    const inside = !!w && w.b.x >= s.b.x && w.b.x + w.b.width <= s.b.x + s.b.width && w.b.y >= s.b.y && w.b.y + w.b.height <= s.b.y + s.b.height;
    check(inside, `picked screen ${i + 1}: the window stands inside it`, inside ? '' : JSON.stringify({ window: w?.b, screen: s.b }));
  }
  // switched off in the settings, then a restart
  await app.call('party-overlay:set-settings', { partyOverlayEnabled: false, partyOverlayPartyEnabled: false });
  await app.call('telemetry:set-settings', { overlayEnabled: false, compassOverlay: false });
  await app.stop();
  await noneAfterStart('restarted with everything off');

  // as an older version left it: the switches off, its own one-time changes already made
  config({ overlayEnabled: false, partyOverlayEnabled: false, partyOverlayPartyEnabled: false, compassOverlay: false, partyOverlayEnabledTouched: true, partyOverlayDefaultOnMigrated: true, partyOverlaySplitDone: true });
  await noneAfterStart('settings of an older version, all off');
} catch (err) {
  console.error(err.message);
  failed++;
}
try { fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); } catch {}
console.log(failed ? `# fail: ${failed}` : '# all as expected');
process.exit(failed ? 1 : 0);
