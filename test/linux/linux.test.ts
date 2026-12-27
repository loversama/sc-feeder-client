/**
 * Linux support: finding Star Citizen under Wine, game detection from /proc, the body cam's window check,
 * start with the computer, and the XWayland relaunch. Every folder is a made-up one in a temporary directory.
 * Run with: npm run test:linux
 */
import { findWindowsGame, launcherRoots } from '../../electron/modules/windows-game-paths';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findLinuxGameRoot, linuxGameRootCandidates, linuxSettingsFix, linuxDefaultLogPath, lutrisPrefix, gameRootInPrefix } from '../../electron/modules/linux-game-paths.ts';
import { detectGame, GameWatcher, readProcCmdlines, wineImageNames, detectionMessage } from '../../electron/modules/game-detect.ts';
import { checkGameWindowLinux, parseNetWmPid, linuxWindowCheckBlocker } from '../../electron/modules/bodycam-window.ts';
import { setLinuxAutostart, isLinuxAutostart, autostartPath, desktopEntry, quoteExecArg } from '../../electron/modules/linux-autostart.ts';
import { xwaylandRelaunch } from '../../electron/startup-guard.ts';
import { displayInfo, ozoneFlag } from '../../electron/modules/linux-display.ts';

const GAME_LINE = '<2026-01-02T03:04:05.000Z> [Notice] <Legacy login response> [CIG-net] User Login Success - Handle[TestPilot] - Time[1] [Team_GameServices][Login]\n';

function tmpHome(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'vl-linux-'));
}

/** A fake Wine prefix holding Star Citizen with the given channels; returns the game root. */
function fakePrefix(prefix: string, channels: Record<string, string | null> = { LIVE: GAME_LINE }): string {
  const root = gameRootInPrefix(prefix);
  for (const [name, log] of Object.entries(channels)) {
    const dir = path.join(root, name);
    fs.mkdirSync(path.join(dir, 'Bin64'), { recursive: true });
    if (log !== null) fs.writeFileSync(path.join(dir, 'Game.log'), log);
  }
  return root;
}

// ---- where the game is -----------------------------------------------------------------------------

test('the LUG / Lutris default prefix (~/Games/star-citizen) is found, with its channels', async () => {
  const home = tmpHome();
  const root = fakePrefix(path.join(home, 'Games', 'star-citizen'), { LIVE: GAME_LINE, PTU: GAME_LINE });
  const hit = await findLinuxGameRoot({ home, env: {} });
  assert.ok(hit);
  assert.equal(hit.root, root);
  assert.equal(hit.root, path.join(home, 'Games/star-citizen/drive_c/Program Files/Roberts Space Industries/StarCitizen'));
  assert.deepEqual(hit.channels.map((c) => c.name), ['LIVE', 'PTU']);
  assert.equal(hit.channels[0].logPath, path.join(root, 'LIVE', 'Game.log'));
  assert.equal(linuxDefaultLogPath(home), path.join(root, 'LIVE', 'Game.log'));
});

test('order: the LUG helper prefix first, then the default, WINEPREFIX, Lutris, Steam, Bottles, Heroic, ~/.wine', async () => {
  const home = tmpHome();
  fs.mkdirSync(path.join(home, '.config', 'starcitizen-lug'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'starcitizen-lug', 'winedir.conf'), '/games/sc-prefix\n');
  fs.mkdirSync(path.join(home, '.config', 'lutris', 'games'), { recursive: true });
  fs.writeFileSync(path.join(home, '.config', 'lutris', 'games', 'star-citizen-1700000000.yml'), 'game:\n  exe: x\n  prefix: ~/lutris-sc\nwine:\n  version: x\n');
  fs.writeFileSync(path.join(home, '.config', 'lutris', 'games', 'other-game-1.yml'), 'game:\n  prefix: /other\n');
  fs.mkdirSync(path.join(home, '.steam', 'steam', 'steamapps', 'compatdata', '3000000001'), { recursive: true });
  fs.mkdirSync(path.join(home, '.local', 'share', 'bottles', 'bottles', 'StarCitizen'), { recursive: true });
  fs.mkdirSync(path.join(home, 'Games', 'Heroic', 'Prefixes', 'default', 'StarCitizen'), { recursive: true });
  const c = await linuxGameRootCandidates({ home, env: { WINEPREFIX: '/opt/wp' } });
  assert.deepEqual(c.map((x) => x.source), ['LUG helper', 'LUG / Lutris default', 'WINEPREFIX', 'Lutris', 'Steam (Proton)', 'Bottles', 'Heroic', 'Wine (~/.wine)']);
  assert.equal(c[0].root, gameRootInPrefix('/games/sc-prefix'));
  assert.equal(c[3].root, gameRootInPrefix(path.join(home, 'lutris-sc')));
  assert.equal(c[4].root, gameRootInPrefix(path.join(home, '.steam/steam/steamapps/compatdata/3000000001/pfx')));
  assert.ok(!c.some((x) => x.root.startsWith('/other')), 'only Star Citizen Lutris configs');
});

test('the first candidate that really holds the game wins (a Proton prefix after empty ones)', async () => {
  const home = tmpHome();
  fs.mkdirSync(path.join(home, 'Games', 'star-citizen'), { recursive: true }); // prefix without the game
  const root = fakePrefix(path.join(home, '.local', 'share', 'Steam', 'steamapps', 'compatdata', '3000000002', 'pfx'));
  const hit = await findLinuxGameRoot({ home, env: {} });
  assert.equal(hit?.root, root);
  assert.equal(hit?.source, 'Steam (Proton)');
});

test('lutrisPrefix reads quoted and plain prefix lines', () => {
  assert.equal(lutrisPrefix('game:\n  prefix: /a/b\n'), '/a/b');
  assert.equal(lutrisPrefix("game:\n  prefix: '/a b/c'\n"), '/a b/c');
  assert.equal(lutrisPrefix('game:\n  exe: x\n'), null);
});

test('settings: a Linux user stuck on the old C:\\ default is re-detected; a folder they chose is left alone', async () => {
  const home = tmpHome();
  const root = fakePrefix(path.join(home, 'Games', 'star-citizen'));
  const winLog = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log';
  const winRoot = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen';
  // what the old version saved: the C:\ default, migrated into a C:\ game root
  let fix = await linuxSettingsFix({ gameRoot: winRoot, migrated: true, logFilePath: winLog }, { home, env: {} });
  assert.deepEqual(fix, { found: true, root, logPath: path.join(root, 'LIVE', 'Game.log'), source: 'LUG / Lutris default' });
  // first run of a new install
  fix = await linuxSettingsFix({ gameRoot: '', migrated: false, logFilePath: linuxDefaultLogPath(home) }, { home, env: {} });
  assert.equal(fix?.found, true);
  // the player's own folder (root or single file) stays
  assert.equal(await linuxSettingsFix({ gameRoot: '/mnt/games/StarCitizen', migrated: true, logFilePath: '/mnt/games/StarCitizen/LIVE/Game.log' }, { home, env: {} }), null);
  assert.equal(await linuxSettingsFix({ gameRoot: '', migrated: true, logFilePath: '/elsewhere/Game.log' }, { home, env: {} }), null);
});

test('settings: nothing found -> the Linux default path (the folder picker does the rest), and it looks again next start', async () => {
  const home = tmpHome();
  const winLog = 'C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Game.log';
  const fix = await linuxSettingsFix({ gameRoot: 'C:\\Program Files\\Roberts Space Industries\\StarCitizen', migrated: true, logFilePath: winLog }, { home, env: {} });
  assert.deepEqual(fix, { found: false, logPath: linuxDefaultLogPath(home) });
  // next start: still nothing chosen -> look again; once installed, it is found
  assert.deepEqual(await linuxSettingsFix({ gameRoot: '', migrated: true, logFilePath: linuxDefaultLogPath(home) }, { home, env: {} }), { found: false, logPath: linuxDefaultLogPath(home) });
  fakePrefix(path.join(home, 'Games', 'star-citizen'));
  // installed later: found, as a game root (so PTU and the other channels are followed too)
  assert.equal((await linuxSettingsFix({ gameRoot: '', migrated: true, logFilePath: linuxDefaultLogPath(home) }, { home, env: {} }))?.found, true);
});

// ---- is the game running ---------------------------------------------------------------------------

function fakeProc(entries: Record<string, string[]>): string {
  const dir = tmpHome();
  for (const [pid, args] of Object.entries(entries)) {
    fs.mkdirSync(path.join(dir, pid), { recursive: true });
    fs.writeFileSync(path.join(dir, pid, 'cmdline'), args.join('\0') + '\0');
  }
  fs.mkdirSync(path.join(dir, 'self')); // non-numeric entries are skipped
  return dir;
}

const GAME_ARGS = ['C:\\Program Files\\Roberts Space Industries\\StarCitizen\\LIVE\\Bin64\\StarCitizen.exe', '-no_login_dialog'];
const LAUNCHER_ARGS = ['/usr/bin/wine64-preloader', 'C:\\Program Files\\Roberts Space Industries\\RSI Launcher\\RSI Launcher.exe'];

test('wine command lines: the program among the first arguments, never a later argument', () => {
  assert.deepEqual(wineImageNames(GAME_ARGS.join('\0')), ['starcitizen.exe', '-no_login_dialog']);
  assert.ok(wineImageNames(LAUNCHER_ARGS.join('\0')).includes('rsi launcher.exe'));
  assert.ok(!wineImageNames(['/bin/bash', '-c', 'echo', 'C:\\x\\StarCitizen.exe'].join('\0')).includes('starcitizen.exe'));
  assert.ok(!wineImageNames(['/usr/bin/vim', 'notes.txt'].join('\0')).includes('starcitizen.exe'));
});

test('Linux detection: StarCitizen.exe under Wine is found in /proc (no tasklist, no PowerShell)', async () => {
  const proc = fakeProc({ '100': ['/usr/bin/bash'], '4242': GAME_ARGS, '4300': LAUNCHER_ARGS });
  const exec = () => assert.fail('no child process on Linux');
  const d = await detectGame({ platform: 'linux', exec: exec as any, listProcesses: () => readProcCmdlines(proc) });
  assert.equal(d.running, true);
  assert.equal(d.via, 'proc');
  assert.match(d.steps.find((s) => s.step === 'proc')!.detail, /pid 4242/);
});

test('Linux detection: the launcher alone is not the game; an unreadable /proc says why', async () => {
  const proc = fakeProc({ '4300': LAUNCHER_ARGS });
  const d = await detectGame({ platform: 'linux', listProcesses: () => readProcCmdlines(proc) });
  assert.equal(d.running, false);
  assert.equal(d.launcherOnly, true);
  assert.match(detectionMessage(d) ?? '', /launcher/);
  const bad = await detectGame({ platform: 'linux', listProcesses: () => readProcCmdlines('/nonexistent-proc-dir') });
  assert.equal(bad.running, false);
  assert.match(bad.error ?? '', /could not read \/proc/);
});

test('Linux detection: a freshly written Game.log counts first; the watcher follows /proc', async () => {
  let t = 1_000_000;
  const d = await detectGame({ platform: 'linux', now: () => t, gameLogMtimeMs: async () => t - 5000, listProcesses: async () => [] });
  assert.equal(d.via, 'game-log');
  let procs = [{ pid: '1', cmdline: GAME_ARGS.join('\0') }];
  const changes: boolean[] = [];
  const w = new GameWatcher({ platform: 'linux', now: () => t, listProcesses: async () => procs, onChange: (r) => changes.push(r) });
  assert.equal((await w.tick()).via, 'proc');
  procs = [];
  t += 10_000;
  assert.equal((await w.tick()).via, 'cached', 'a positive survives one negative look');
  t += 61_000;
  assert.equal((await w.tick()).running, false);
  assert.deepEqual(changes, [true, false]);
});

test('macOS: detection is off and says so', async () => {
  const d = await detectGame({ platform: 'darwin' });
  assert.equal(d.running, false);
  assert.match(detectionMessage(d) ?? '', /not available/);
});

// ---- body cam window check ---------------------------------------------------------------------------

test('body cam on Linux: the X11 window must belong to StarCitizen.exe (via _NET_WM_PID), else nothing is captured', async () => {
  assert.equal(parseNetWmPid('_NET_WM_PID(CARDINAL) = 4242\n'), '4242');
  assert.equal(parseNetWmPid('_NET_WM_PID:  not found.\n'), null);
  const calls: string[][] = [];
  const exec = (file: string, args: string[], _o: unknown, cb: (e: Error | null, out: string) => void) => {
    calls.push([file, ...args]);
    cb(null, '_NET_WM_PID(CARDINAL) = 4242\n');
  };
  const deps = { exec: exec as any, xprop: async () => '/usr/bin/xprop' };
  assert.equal(await checkGameWindowLinux('77594627', { ...deps, readCmdline: async () => GAME_ARGS.join('\0') }), 'yes');
  assert.deepEqual(calls[0], ['/usr/bin/xprop', '-id', '77594627', '_NET_WM_PID']);
  assert.equal(await checkGameWindowLinux('77594627', { ...deps, readCmdline: async () => '/usr/bin/firefox\0' }), 'no');
  assert.equal(await checkGameWindowLinux('77594627', { ...deps, xprop: async () => null }), 'unknown', 'no xprop: fail closed');
  assert.equal(await checkGameWindowLinux('1; rm -rf /', deps), 'unknown');
  assert.match((await linuxWindowCheckBlocker({}, async () => '/usr/bin/xprop')) ?? '', /X11 or XWayland/);
  assert.match((await linuxWindowCheckBlocker({ DISPLAY: ':0' }, async () => null)) ?? '', /xprop/);
  assert.equal(await linuxWindowCheckBlocker({ DISPLAY: ':0' }, async () => '/usr/bin/xprop'), null);
});

// ---- start with the computer --------------------------------------------------------------------------

test('start with the computer on Linux: an XDG autostart entry that starts the AppImage hidden', async () => {
  const home = tmpHome();
  const deps = { home, env: { APPIMAGE: '/home/someone/Apps/VOIDLOG.GG "beta".AppImage' }, execPath: '/tmp/.mount_x/voidlog' };
  assert.equal(await isLinuxAutostart(deps), false);
  await setLinuxAutostart(true, deps);
  const file = autostartPath(deps);
  assert.equal(file, path.join(home, '.config', 'autostart', 'voidlog.gg.desktop'));
  const text = fs.readFileSync(file, 'utf8');
  assert.match(text, /^Exec="\/home\/someone\/Apps\/VOIDLOG.GG \\"beta\\".AppImage" --hidden$/m);
  assert.equal(await isLinuxAutostart(deps), true);
  // switched off in the desktop's own settings
  fs.writeFileSync(file, text + 'Hidden=true\n');
  assert.equal(await isLinuxAutostart(deps), false);
  await setLinuxAutostart(false, deps);
  assert.equal(fs.existsSync(file), false);
  await setLinuxAutostart(false, deps); // already off: no error
  assert.equal(quoteExecArg('a$b`c\\d'), '"a\\$b\\`c\\\\d"');
  assert.match(desktopEntry('/x'), /^\[Desktop Entry\]\nType=Application\n/);
});

// ---- XWayland ---------------------------------------------------------------------------------------------

test('Wayland with XWayland: relaunch once under X11 (the AppImage, not its temporary mount); otherwise start normally', () => {
  const wl = { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0', APPIMAGE: '/apps/VOIDLOG.AppImage' };
  assert.deepEqual(xwaylandRelaunch('linux', wl, ['/tmp/.mount_x/voidlog', '--hidden'], '/tmp/.mount_x/voidlog'), { execPath: '/apps/VOIDLOG.AppImage', args: ['--hidden', '--ozone-platform=x11'] });
  assert.equal(xwaylandRelaunch('linux', wl, ['/x', '--ozone-platform=x11'], '/x'), null, 'no loop');
  assert.equal(xwaylandRelaunch('linux', { ...wl, VOIDLOG_WAYLAND: '1' }, ['/x'], '/x'), null);
  assert.equal(xwaylandRelaunch('linux', { WAYLAND_DISPLAY: 'wayland-0' }, ['/x'], '/x'), null, 'no XWayland');
  assert.equal(xwaylandRelaunch('linux', { DISPLAY: ':0' }, ['/x'], '/x'), null, 'X11 session');
  assert.equal(xwaylandRelaunch('win32', wl, ['/x'], '/x'), null);
});

test('Settings > About shows the display mode; native Wayland says why overlays and hotkeys will probably not work', () => {
  const wl = { WAYLAND_DISPLAY: 'wayland-0', DISPLAY: ':0' };
  const xw = displayInfo('linux', wl, ['/x', '--hidden', '--ozone-platform=x11']);
  assert.equal(xw.mode, 'xwayland');
  assert.equal(xw.overlaysWork, true);
  assert.match(xw.summary, /VOIDLOG_WAYLAND=1/);
  assert.match(xw.trayNote ?? '', /AppIndicator/);
  const own = displayInfo('linux', { ...wl, VOIDLOG_WAYLAND: '1' }, ['/x']);
  assert.equal(own.mode, 'wayland');
  assert.equal(own.overlaysWork, false);
  assert.match(own.reason ?? '', /VOIDLOG_WAYLAND=1.*overlays and hotkeys will probably not work/);
  assert.match(displayInfo('linux', { WAYLAND_DISPLAY: 'wayland-0' }, ['/x']).reason ?? '', /XWayland is not available/);
  assert.equal(displayInfo('linux', { DISPLAY: ':0', XDG_SESSION_TYPE: 'x11' }, ['/x']).mode, 'x11');
  assert.equal(displayInfo('win32', wl, ['/x']).mode, null);
  assert.equal(ozoneFlag(['/x', '--ozone-platform', 'Wayland']), 'wayland');
  assert.equal(ozoneFlag(['/x', '--ozone-platform-hint=x11']), 'x11');
  assert.equal(ozoneFlag(['/x']), null);
});

test('an entry switched off in the desktop stays off at a start, and the switch in the app turns it on', async () => {
  const home = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'voidlog-autostart-'));
  try {
    const deps = { home, env: {}, execPath: '/opt/voidlog' };
    await setLinuxAutostart(true, deps);
    const file = autostartPath(deps);
    const off = (await fs.promises.readFile(file, 'utf8')).replace('X-GNOME-Autostart-enabled=true', 'X-GNOME-Autostart-enabled=false');
    await fs.promises.writeFile(file, off);
    await setLinuxAutostart(true, deps, true);
    assert.equal(await fs.promises.readFile(file, 'utf8'), off);
    await setLinuxAutostart(true, deps);
    assert.equal(await isLinuxAutostart(deps), true);
  } finally {
    await fs.promises.rm(home, { recursive: true, force: true });
  }
});

test('an AppImage that only starts unpacked says so in its entry, and keeps saying so', async () => {
  const home = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'voidlog-autostart-'));
  try {
    const env = { APPIMAGE: '/apps/voidlog.AppImage' };
    const deps = { home, env: { ...env, APPIMAGE_EXTRACT_AND_RUN: '1' }, execPath: '/tmp/x/voidlog' };
    const exec = async () => /^Exec=.*$/m.exec(await fs.promises.readFile(autostartPath(deps), 'utf8'))![0];
    await setLinuxAutostart(true, deps);
    assert.equal(await exec(), 'Exec=env APPIMAGE_EXTRACT_AND_RUN=1 "/apps/voidlog.AppImage" --hidden');
    assert.equal(await isLinuxAutostart(deps), true);
    // started once without it: the line is kept
    await setLinuxAutostart(true, { ...deps, env }, true);
    assert.equal(await exec(), 'Exec=env APPIMAGE_EXTRACT_AND_RUN=1 "/apps/voidlog.AppImage" --hidden');
  } finally {
    await fs.promises.rm(home, { recursive: true, force: true });
  }
});

test('windows: the game is found on whichever drive it is, the one played last first', async () => {
  const base = await (await import('node:fs/promises')).mkdtemp((await import('node:path')).join((await import('node:os')).tmpdir(), 'vl-win-'));
  const fs = await import('node:fs/promises');
  const make = async (dir: string, age: number) => {
    await fs.mkdir(`${base}/${dir}/LIVE`, { recursive: true });
    await fs.writeFile(`${base}/${dir}/LIVE/Game.log`, 'x');
    const at = new Date(Date.now() - age);
    await fs.utimes(`${base}/${dir}/LIVE/Game.log`, at, at);
  };
  assert.equal(await findWindowsGame({ drives: [`${base}/c`, `${base}/e`] }), null);
  await make('c/Program Files/Roberts Space Industries/StarCitizen', 90 * 86_400_000);
  await make('e/StarCitizen', 1000);
  assert.deepEqual(await findWindowsGame({ drives: [`${base}/c`, `${base}/e`, `${base}/none`] }), { root: `${base}/e/StarCitizen`, logPath: `${base}/e/StarCitizen/LIVE/Game.log` });
});

test('windows: the folders the launcher names, however its log writes them', () => {
  assert.deepEqual(launcherRoots('x "Launching Star Citizen LIVE from (F:\\\\My Games\\\\StarCitizen\\\\LIVE)" y D:/SC/StarCitizen/PTU/Bin64'), ['F:\\My Games\\StarCitizen', 'D:\\SC\\StarCitizen']);
});
