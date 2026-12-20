/** Pure helpers for the main-process bootstrap (electron/main.ts). No Electron imports. */

/** A module/package that could not be resolved, e.g. app files still being written by an update. */
export function isMissingModuleError(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === 'string' ? e.code : '';
  if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') return true;
  return /Cannot find (package|module)/i.test(String(e?.message ?? err));
}

/** Modules a sandboxed preload may require (Electron's sandbox allowlist). */
const SANDBOX_PRELOAD_MODULES = new Set(['electron', 'events', 'timers', 'url', 'node:events', 'node:timers', 'node:url']);

/**
 * A sandboxed preload must be one self-contained file: no import()/import statements and no
 * require() of anything but the sandbox modules (a split chunk such as './index.mjs' cannot load).
 */
export function preloadBundleProblems(code: string): string[] {
  const problems: string[] = [];
  for (const m of code.matchAll(/(?<![\w$.])require\(\s*["']([^"']+)["']\s*\)/g)) {
    if (!SANDBOX_PRELOAD_MODULES.has(m[1])) problems.push(`require('${m[1]}')`);
  }
  for (const m of code.matchAll(/(?<![\w$.])import\(\s*["']([^"']+)["']\s*\)/g)) problems.push(`import('${m[1]}')`);
  if (/^\s*import\s.+\sfrom\s+["']/m.test(code)) problems.push('ESM import statement');
  return [...new Set(problems)];
}

/**
 * Linux on a Wayland desktop: Electron would run as a native Wayland client, where always-on-top overlays are not
 * kept above the game, global hotkeys do not register and window positions are ignored. The game itself runs under
 * Wine as an X11 window (XWayland), so the app relaunches itself under XWayland too when it is available.
 * Returns how to relaunch (the program and its arguments), or null to start normally.
 * VOIDLOG_WAYLAND=1, or an explicit --ozone-platform / --ozone-platform-hint, keeps the choice with the player.
 */
export function xwaylandRelaunch(platform: string, env: Record<string, string | undefined>, argv: string[], execPath: string): { execPath: string; args: string[] } | null {
  if (platform !== 'linux') return null;
  if (!env.WAYLAND_DISPLAY && env.XDG_SESSION_TYPE !== 'wayland') return null;
  if (!env.DISPLAY) return null; // no XWayland: stay on Wayland (overlays and hotkeys explain themselves)
  if (env.VOIDLOG_WAYLAND === '1') return null;
  if (argv.some((a) => /^--ozone-platform(-hint)?(=|$)/.test(a))) return null;
  // From an AppImage, execPath is inside a mount that goes away when this process exits: relaunch the AppImage.
  const program = env.APPIMAGE || execPath;
  return { execPath: program, args: [...argv.slice(1), '--ozone-platform=x11'] };
}
