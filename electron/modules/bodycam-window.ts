/**
 * Does this window belong to StarCitizen.exe? Used to make sure the window we are about to capture
 * is really the game (a browser tab or Explorer window can have the same title).
 *
 * No native dependencies and no compiled code: a FIXED PowerShell one-liner compares the window
 * handle with the MainWindowHandle of every StarCitizen process. The only input is the numeric HWND,
 * validated as digits and embedded as a quoted literal in an -EncodedCommand script. PowerShell is
 * started from its absolute path under %SystemRoot% (never resolved through PATH).
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { wineImageNames } from './game-detect';

export const GAME_PROCESS_NAME = 'StarCitizen';

/** 'yes' / 'no' = the check ran; 'unknown' = it could not run (PowerShell missing, timeout, odd output). */
export type WindowCheck = 'yes' | 'no' | 'unknown';

/** HWND from an Electron window source id: "window:<hwnd>:<n>". Null for anything else (screens...). */
export function hwndFromSourceId(id: string): string | null {
  const m = /^window:(\d{1,20}):\d+$/.exec(id);
  return m ? m[1] : null;
}

/** Fixed script body; the (digits-only) HWND is prepended as `$h = '<digits>'` by buildScript(). */
export const PS_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  `$m = @(Get-Process -Name ${GAME_PROCESS_NAME} -ErrorAction SilentlyContinue | ForEach-Object { $_.MainWindowHandle.ToInt64() })`,
  "if ($m -contains [int64]$h) { 'yes' } else { 'no' }",
].join('; ');

export function buildScript(hwnd: string): string {
  if (!/^\d{1,20}$/.test(hwnd)) throw new Error('bad hwnd');
  return `$h = '${hwnd}'; ${PS_SCRIPT}`;
}

export function powershellPath(env: NodeJS.ProcessEnv = process.env): string {
  const root = env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows';
  return path.win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

export type ExecFn = (file: string, args: string[], opts: { windowsHide: boolean; timeout: number }, cb: (err: Error | null, stdout: string) => void) => unknown;

/** Run the check for one HWND. */
export function checkGameWindow(hwnd: string, exec: ExecFn = execFile as unknown as ExecFn, env: NodeJS.ProcessEnv = process.env): Promise<WindowCheck> {
  if (!/^\d{1,20}$/.test(hwnd)) return Promise.resolve('unknown');
  return new Promise((resolve) => {
    exec(
      powershellPath(env),
      // -EncodedCommand (UTF-16LE base64) avoids every quoting problem; the script is fixed apart from the digits-only HWND.
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(buildScript(hwnd), 'utf16le').toString('base64')],
      { windowsHide: true, timeout: 20000 },
      (err, stdout) => {
        if (err) return resolve('unknown');
        const out = String(stdout).trim();
        resolve(out === 'yes' ? 'yes' : out === 'no' ? 'no' : 'unknown');
      },
    );
  });
}

/**
 * Short per-HWND cache (default 3 s) so back-to-back calls do not each start PowerShell, but a window
 * that stops being the game is noticed within seconds. 'unknown' is never cached. `fresh` bypasses
 * the cache (used immediately before opening a capture). Windows handles can be recycled, so the
 * cache is deliberately tiny; the process id is not part of the key because it is not known without
 * running the check.
 */
export function makeProcessChecker(check: (hwnd: string) => Promise<WindowCheck>, opts: { ttlMs?: number; now?: () => number } = {}) {
  const ttl = opts.ttlMs ?? 3000;
  const now = opts.now ?? Date.now;
  const cache = new Map<string, { at: number; v: 'yes' | 'no' }>();
  return async (hwnd: string, o: { fresh?: boolean } = {}): Promise<WindowCheck> => {
    const hit = cache.get(hwnd);
    if (!o.fresh && hit && now() - hit.at < ttl) return hit.v;
    const v = await check(hwnd);
    if (v === 'unknown') cache.delete(hwnd);
    else cache.set(hwnd, { at: now(), v });
    if (cache.size > 50) cache.delete(cache.keys().next().value as string);
    return v;
  };
}

// --- Linux (X11 / XWayland) ------------------------------------------------------------------------

/** xprop from a fixed system folder (never resolved through PATH). */
export const XPROP_PATHS = ['/usr/bin/xprop', '/bin/xprop', '/usr/local/bin/xprop'];

/** `_NET_WM_PID(CARDINAL) = 1234` -> '1234'. */
export function parseNetWmPid(stdout: string): string | null {
  const m = /_NET_WM_PID\(CARDINAL\) = (\d{1,10})\s*$/m.exec(String(stdout));
  return m ? m[1] : null;
}

export type LinuxWindowDeps = {
  exec?: ExecFn;
  /** First existing xprop, or null. */
  xprop?: () => Promise<string | null>;
  /** /proc/<pid>/cmdline of one process. */
  readCmdline?: (pid: string) => Promise<string>;
};

async function firstExisting(paths: string[]): Promise<string | null> {
  for (const p of paths) {
    try {
      await fs.access(p);
      return p;
    } catch {
      /* next */
    }
  }
  return null;
}

/**
 * Linux: the window id from the capture source is an X11 window. Its _NET_WM_PID (set by Wine) must be a process
 * whose program is StarCitizen.exe. Without X11 or xprop the answer is 'unknown', so nothing is captured.
 */
export async function checkGameWindowLinux(xid: string, deps: LinuxWindowDeps = {}): Promise<WindowCheck> {
  if (!/^\d{1,20}$/.test(xid)) return 'unknown';
  const xprop = await (deps.xprop ?? (() => firstExisting(XPROP_PATHS)))();
  if (!xprop) return 'unknown';
  const exec = deps.exec ?? (execFile as unknown as ExecFn);
  const stdout = await new Promise<string | null>((resolve) => {
    exec(xprop, ['-id', xid, '_NET_WM_PID'], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? null : String(out)));
  });
  if (stdout === null) return 'unknown';
  const pid = parseNetWmPid(stdout);
  if (!pid) return 'no';
  try {
    const cmd = await (deps.readCmdline ?? ((p: string) => fs.readFile(`/proc/${p}/cmdline`, 'latin1')))(pid);
    return wineImageNames(cmd).includes('starcitizen.exe') ? 'yes' : 'no';
  } catch {
    return 'unknown';
  }
}

/** Why the body cam cannot confirm the game window on this system, or null when it can try. */
export async function linuxWindowCheckBlocker(env: Record<string, string | undefined> = process.env, xprop: () => Promise<string | null> = () => firstExisting(XPROP_PATHS)): Promise<string | null> {
  if (!env.DISPLAY) return 'The body cam on Linux needs an X11 or XWayland session (no DISPLAY is set).';
  if (!(await xprop())) return 'The body cam on Linux needs xprop to confirm the game window. Install it (package x11-utils or xorg-xprop).';
  return null;
}

/** The window check for this platform. */
export function checkGameWindowForPlatform(hwnd: string, platform: NodeJS.Platform = process.platform): Promise<WindowCheck> {
  if (platform === 'linux') return checkGameWindowLinux(hwnd);
  if (platform === 'win32') return checkGameWindow(hwnd);
  return Promise.resolve('unknown');
}
