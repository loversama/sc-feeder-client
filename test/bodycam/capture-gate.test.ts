/** The body cam's one door to the window list: never the desktop's screen-share dialog, never asking twice after a failure. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { captureBlocker, capturerUsesPortal, CaptureGate } from '../../electron/modules/capture-gate';
import { BodycamSharer, type CamSource } from '../../electron/modules/bodycam';
import { LiveSharer } from '../../electron/modules/bodycam-live';
import { waylandDesktop, x11CaptureEnv, xwaylandRelaunch } from '../../electron/startup-guard';
import { displayInfo } from '../../electron/modules/linux-display';

const KDE = { XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':1' };
const X11 = ['voidlog', '--ozone-platform=x11'];
const after = (env: Record<string, string | undefined>, argv = X11) => ({ ...env, ...x11CaptureEnv('linux', env, argv) });

test('XWayland: the relaunched app no longer looks like a Wayland session to the capturer, and still knows the desktop', () => {
  const relaunch = xwaylandRelaunch('linux', KDE, ['voidlog', '--hidden'], '/x')!;
  const env = { ...KDE, ...x11CaptureEnv('linux', KDE, relaunch.args) };
  assert.equal(capturerUsesPortal('linux', KDE), true, 'this is what opened the dialog');
  assert.equal(capturerUsesPortal('linux', env), false);
  assert.equal(env.WAYLAND_DISPLAY, 'wayland-0', 'a browser opened by a link still finds Wayland');
  assert.equal(displayInfo('linux', env, ['voidlog', ...relaunch.args]).mode, 'xwayland');
  assert.equal(captureBlocker('linux', env, ['voidlog', ...relaunch.args]), null);
  assert.equal(xwaylandRelaunch('linux', env, ['voidlog', ...relaunch.args], '/x'), null, 'no loop');
  // started again by the updater, with our environment but without the flag
  assert.ok(xwaylandRelaunch('linux', env, ['voidlog'], '/x'));
  const bare = after({ XDG_SESSION_TYPE: 'wayland', DISPLAY: ':1' });
  assert.equal(displayInfo('linux', bare, X11).mode, 'xwayland', 'also when only XDG_SESSION_TYPE named the desktop');
  assert.ok(waylandDesktop(bare));
});

test('the environment is left alone on X11, Windows, macOS and a native Wayland run', () => {
  for (const [p, env, argv] of [['linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, X11], ['win32', KDE, X11], ['darwin', KDE, X11], ['linux', { ...KDE, VOIDLOG_WAYLAND: '1' }, ['voidlog']], ['linux', KDE, ['voidlog', '--ozone-platform=wayland']], ['linux', { ...KDE, DISPLAY: undefined }, X11]] as const)
    assert.equal(x11CaptureEnv(p, env, [...argv]), null);
});

test('native Wayland, or no X11 at all: nothing is asked, and the reason is plain', async () => {
  for (const [env, argv] of [[{ ...KDE, VOIDLOG_WAYLAND: '1' }, ['voidlog']], [KDE, ['voidlog', '--ozone-platform=wayland']], [{ XDG_SESSION_TYPE: 'wayland', WAYLAND_DISPLAY: 'wayland-0' }, ['voidlog']], [KDE, X11]] as const) {
    const g = gate({ env, argv: [...argv] });
    await assert.rejects(g.gate.sources({}), /not available on this setup/);
    g.gate.rearm();
    await assert.rejects(g.gate.sources({}), /not available on this setup/, 'switching it on again does not ask either');
    assert.equal(g.asked(), 0);
  }
  assert.equal(captureBlocker('win32', {}, []), null);
});

function gate(o: { env?: Record<string, string | undefined>; argv?: string[]; platform?: string; answer?: () => Promise<CamSource[]> } = {}) {
  let asked = 0;
  const g = new CaptureGate<any, CamSource>({ platform: o.platform ?? 'linux', env: o.env ?? after(KDE), argv: o.argv ?? X11, timeoutMs: 30, getSources: () => (asked++, (o.answer ?? (async () => []))()) });
  return { gate: g, asked: () => asked };
}
const refuse = async () => { throw new Error('Failed to get sources.'); };

test('one failure, refusal or unanswered request stops it until the player switches it on again', async () => {
  for (const answer of [refuse, () => new Promise<never>(() => {})]) {
    const g = gate({ answer });
    for (let i = 0; i < 5; i++) await assert.rejects(g.gate.sources({}), /stopped.*switch it off and on again/);
    assert.equal(g.asked(), 1);
    g.gate.rearm();
    await assert.rejects(g.gate.sources({}));
    assert.equal(g.asked(), 2);
  }
});

test('Windows keeps retrying as before: there is no dialog there', async () => {
  const g = gate({ platform: 'win32', env: {}, answer: refuse });
  for (let i = 0; i < 3; i++) await assert.rejects(g.gate.sources({}), /Failed to get sources/);
  assert.deepEqual([g.asked(), g.gate.unavailable()], [3, null]);
});

test('pictures and live view use the same stop: after a refusal neither asks again', async () => {
  const g = gate({ answer: refuse });
  let shown = '';
  const common = { isGameRunning: () => true, isOnline: () => true, unavailable: () => g.gate.unavailable(), setTimer: () => 0, clearTimer: () => undefined };
  const still = new BodycamSharer({ ...common, getSettings: () => ({ enabled: true, intervalSec: 5, orgs: ['TEST'] }), isGameWindow: async () => true, getWindowSources: (o) => g.gate.sources(o), upload: async () => ({ ok: true }) });
  const live = new LiveSharer({ ...common, getSettings: () => ({ enabled: true, allowLive: true, orgs: ['TEST'] }), findWindow: async () => (await g.gate.sources({}), null), openCapture: async () => undefined, grab: async () => null, closeCapture: () => undefined, send: () => true, onStatus: (s) => void (shown = s.detail ?? '') });
  for (let i = 0; i < 4; i++) assert.equal((await still.tick()).state, 'unavailable');
  live.start({ fps: 5, width: 480, height: 270, maxFrameBytes: 10_000, maxKbps: 400, viewers: 1 });
  for (let i = 0; i < 4; i++) await live.tick();
  assert.match(shown, /switch it off and on again/);
  assert.equal(g.asked(), 1);
});

test('switched off: the window list is never asked for', async () => {
  const g = gate();
  const off = new BodycamSharer({ getSettings: () => ({ enabled: false, intervalSec: 5, orgs: ['TEST'] }), isGameRunning: () => true, isOnline: () => true, isGameWindow: async () => true, getWindowSources: (o) => g.gate.sources(o), upload: async () => undefined, setTimer: () => 0 });
  for (let i = 0; i < 3; i++) await off.tick();
  assert.equal(g.asked(), 0);
});

test('every window list in the app goes through the gate', () => {
  const files = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(d, e.name)) : /\.ts$/.test(e.name) ? [path.join(d, e.name)] : []));
  const calls = files('electron').flatMap((f) => fs.readFileSync(f, 'utf8').split('\n').filter((l) => /desktopCapturer\.getSources\(|getDisplayMedia\(/.test(l) && !/^\s*(\*|\/\/)/.test(l)).map((l) => `${path.basename(f)}: ${l.trim()}`));
  assert.deepEqual(calls.map((c) => c.split(':')[0]), ['bodycam-manager.ts']);
  assert.match(calls[0], /getSources: async \(opts\) =>/);
});
