/**
 * Linux: how VOIDLOG is drawn on this desktop, for Settings > About and the overlay / hotkey settings.
 * On a Wayland desktop the app relaunches itself under XWayland (startup-guard.ts xwaylandRelaunch), where
 * always-on-top overlays, global hotkeys and window places work. Native Wayland is kept only when the player asks
 * for it (VOIDLOG_WAYLAND=1, or their own --ozone-platform flag) or when there is no XWayland (no DISPLAY).
 * Pure (no Electron), so it is tested without a desktop.
 */

export type DisplayMode = 'x11' | 'xwayland' | 'wayland';

export type DisplayInfo = {
  platform: string;
  /** null off Linux */
  mode: DisplayMode | null;
  /** In-game overlays, global hotkeys and window places can work in this mode. */
  overlaysWork: boolean;
  /** One line for Settings > About. */
  summary: string;
  /** Why overlays and hotkeys will probably not work (null when they work). They stay switchable: some compositors allow them. */
  reason: string | null;
  /** The GNOME tray caveat (null off Linux). */
  trayNote: string | null;
};

const TRAY_NOTE =
  'GNOME shows no tray icons unless the AppIndicator extension is on (Ubuntu has it by default; elsewhere install "AppIndicator and KStatusNotifierItem Support"). Without it, open VOIDLOG from its window or the app menu.';

/** The value of --ozone-platform or --ozone-platform-hint on the command line, lower case, or null. */
export function ozoneFlag(argv: string[]): string | null {
  for (let i = 0; i < argv.length; i++) {
    const m = /^--ozone-platform(?:-hint)?(?:=(.*))?$/.exec(argv[i]);
    if (m) return (m[1] ?? argv[i + 1] ?? '').toLowerCase();
  }
  return null;
}

export function displayInfo(platform: string, env: Record<string, string | undefined>, argv: string[]): DisplayInfo {
  if (platform !== 'linux') return { platform, mode: null, overlaysWork: true, summary: '', reason: null, trayNote: null };
  const base = { platform, trayNote: TRAY_NOTE };
  const waylandSession = !!env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland';
  if (!waylandSession) return { ...base, mode: 'x11', overlaysWork: true, summary: 'X11 desktop: overlays, hotkeys and window places work.', reason: null };
  const flag = ozoneFlag(argv);
  if (flag === 'x11' && env.DISPLAY) {
    return { ...base, mode: 'xwayland', overlaysWork: true, summary: 'Wayland desktop, VOIDLOG runs under XWayland so overlays, hotkeys and window places work. Set VOIDLOG_WAYLAND=1 to run it as a native Wayland app instead.', reason: null };
  }
  const why =
    env.VOIDLOG_WAYLAND === '1'
      ? 'VOIDLOG runs as a native Wayland app because VOIDLOG_WAYLAND=1 is set'
      : !env.DISPLAY
        ? 'VOIDLOG runs as a native Wayland app because XWayland is not available on this desktop'
        : `VOIDLOG runs as a native Wayland app because it was started with --ozone-platform=${flag || '?'}`;
  const reason = `${why}. Wayland does not let apps keep a window above the game, register global hotkeys or place their windows, so in-game overlays and hotkeys will probably not work. Unset VOIDLOG_WAYLAND (with XWayland installed) to use them.`;
  return { ...base, mode: 'wayland', overlaysWork: false, summary: `${why}.`, reason };
}
