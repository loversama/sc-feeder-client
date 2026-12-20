/**
 * Where Star Citizen lives on Linux. The game runs under Wine, so the install is inside a Wine prefix:
 *
 *   <prefix>/drive_c/Program Files/Roberts Space Industries/StarCitizen/<LIVE|PTU|...>/Game.log
 *
 * Places looked at, in order (the first that holds a channel folder wins; the folder picker handles the rest):
 *   1. the prefix the Star Citizen LUG helper remembers: ${XDG_CONFIG_HOME:-~/.config}/starcitizen-lug/winedir.conf
 *   2. ~/Games/star-citizen: the LUG helper's and the LUG Lutris installer's default prefix
 *   3. $WINEPREFIX
 *   4. Lutris game configs (`prefix:` in ~/.config/lutris/games/*.yml, ~/.local/share/lutris/games/*.yml, Flatpak)
 *   5. Steam / Proton prefixes: <Steam>/steamapps/compatdata/<id>/pfx (native and Flatpak Steam)
 *   6. Bottles: ~/.local/share/bottles/bottles/<name> (native and Flatpak)
 *   7. Heroic: ~/Games/Heroic/Prefixes/<name> and ~/Games/Heroic/Prefixes/default/<name>
 *   8. ~/.wine
 *
 * Pure apart from the injected fs, so it is tested with a fake home folder (no Electron).
 */
import fsp from 'node:fs/promises';
import nodePath from 'node:path';
import { discoverChannels, type ChannelInfo } from './game-channels';

/** Inside a Wine prefix, the folder that holds LIVE, PTU, ... */
export const WINE_GAME_DIR = ['drive_c', 'Program Files', 'Roberts Space Industries', 'StarCitizen'];

export type LinuxPathDeps = {
  home: string;
  env?: Record<string, string | undefined>;
  readFile?: (p: string) => Promise<string>;
  readDir?: (p: string) => Promise<string[]>;
};

export type GameRootCandidate = { root: string; source: string };

export function gameRootInPrefix(prefix: string): string {
  return nodePath.posix.join(prefix, ...WINE_GAME_DIR);
}

function expandHome(p: string, home: string): string {
  const t = p.trim();
  if (t === '~') return home;
  if (t.startsWith('~/')) return nodePath.posix.join(home, t.slice(2));
  return t;
}

/** `prefix: /home/x/Games/star-citizen` (optionally quoted) from a Lutris game .yml. */
export function lutrisPrefix(yml: string): string | null {
  const m = /^\s*prefix:\s*['"]?([^'"\n#]+?)['"]?\s*$/m.exec(yml);
  return m ? m[1] : null;
}

/** Every place to look, in order, without touching the disk beyond reading small config files and folder lists. */
export async function linuxGameRootCandidates(deps: LinuxPathDeps): Promise<GameRootCandidate[]> {
  const { home } = deps;
  const env: Record<string, string | undefined> = deps.env ?? {};
  const readFile = deps.readFile ?? ((p: string) => fsp.readFile(p, 'utf8'));
  const readDir = deps.readDir ?? ((p: string) => fsp.readdir(p));
  const j = nodePath.posix.join;
  const out: GameRootCandidate[] = [];
  const seen = new Set<string>();
  const add = (prefix: string | null | undefined, source: string) => {
    if (!prefix) return;
    const p = expandHome(prefix, home);
    if (!p.startsWith('/')) return;
    const root = gameRootInPrefix(nodePath.posix.normalize(p).replace(/\/+$/, ''));
    if (seen.has(root)) return;
    seen.add(root);
    out.push({ root, source });
  };
  const list = async (dir: string) => {
    try {
      return (await readDir(dir)).sort();
    } catch {
      return [] as string[];
    }
  };

  const config = env.XDG_CONFIG_HOME || j(home, '.config');
  const data = env.XDG_DATA_HOME || j(home, '.local', 'share');

  // 1. LUG helper
  try {
    add((await readFile(j(config, 'starcitizen-lug', 'winedir.conf'))).split('\n')[0], 'LUG helper');
  } catch {
    /* not used */
  }
  // 2. LUG / Lutris default
  add(j(home, 'Games', 'star-citizen'), 'LUG / Lutris default');
  // 3. $WINEPREFIX
  add(env.WINEPREFIX, 'WINEPREFIX');
  // 4. Lutris configs
  for (const dir of [j(config, 'lutris', 'games'), j(data, 'lutris', 'games'), j(home, '.var', 'app', 'net.lutris.Lutris', 'config', 'lutris', 'games'), j(home, '.var', 'app', 'net.lutris.Lutris', 'data', 'lutris', 'games')]) {
    for (const f of await list(dir)) {
      if (!/star[-_ ]?citizen/i.test(f) || !/\.ya?ml$/i.test(f)) continue;
      try {
        add(lutrisPrefix(await readFile(j(dir, f))), 'Lutris');
      } catch {
        /* unreadable */
      }
    }
  }
  // 5. Steam / Proton
  for (const steam of [j(home, '.steam', 'steam'), j(data, 'Steam'), j(home, '.var', 'app', 'com.valvesoftware.Steam', '.local', 'share', 'Steam'), j(home, '.var', 'app', 'com.valvesoftware.Steam', 'data', 'Steam')]) {
    const compat = j(steam, 'steamapps', 'compatdata');
    for (const id of await list(compat)) add(j(compat, id, 'pfx'), 'Steam (Proton)');
  }
  // 6. Bottles
  for (const dir of [j(data, 'bottles', 'bottles'), j(home, '.var', 'app', 'com.usebottles.bottles', 'data', 'bottles', 'bottles')]) {
    for (const b of await list(dir)) add(j(dir, b), 'Bottles');
  }
  // 7. Heroic
  const heroic = j(home, 'Games', 'Heroic', 'Prefixes');
  for (const p of await list(heroic)) {
    if (p === 'default') for (const q of await list(j(heroic, 'default'))) add(j(heroic, 'default', q), 'Heroic');
    else add(j(heroic, p), 'Heroic');
  }
  // 8. plain Wine
  add(j(home, '.wine'), 'Wine (~/.wine)');
  return out;
}

export type FoundGameRoot = GameRootCandidate & { channels: ChannelInfo[] };

/** The first candidate that holds at least one channel folder (LIVE, PTU, ...), or null. */
export async function findLinuxGameRoot(deps: LinuxPathDeps): Promise<FoundGameRoot | null> {
  for (const c of await linuxGameRootCandidates(deps)) {
    const channels = await discoverChannels(c.root);
    if (channels.length) return { ...c, channels };
  }
  return null;
}

/** Built-in Game.log path on Linux before anything is found: the LUG default prefix. */
export function linuxDefaultLogPath(home: string): string {
  return nodePath.posix.join(gameRootInPrefix(nodePath.posix.join(home, 'Games', 'star-citizen')), 'LIVE', 'Game.log');
}

/** A Windows-style path (C:\..., \\server\...) - useless on Linux, left over from the old built-in default. */
export function isWindowsPath(p: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');
}

export type GameFolderSettings = { gameRoot: string; migrated: boolean; logFilePath: string };
export type LinuxSettingsFix = { found: true; root: string; logPath: string; source: string } | { found: false; logPath: string };

/**
 * Linux start-up: does the saved game folder need (re)detecting, and what should it become?
 * null = leave the settings alone (the player's own choice, or a folder that works).
 * Detects when: the saved root or log path is a Windows path (the old built-in default, which also got
 * migrated into gameRoot), or no folder was chosen (still the built-in Linux default, single-file).
 */
export async function linuxSettingsFix(s: GameFolderSettings, deps: LinuxPathDeps): Promise<LinuxSettingsFix | null> {
  const fallback = linuxDefaultLogPath(deps.home);
  const stuckOnWindows = isWindowsPath(s.gameRoot) || (!s.gameRoot && isWindowsPath(s.logFilePath));
  const nothingChosen = !s.gameRoot && (!s.logFilePath || s.logFilePath === fallback);
  const firstRun = !s.migrated && (!s.logFilePath || isWindowsPath(s.logFilePath) || s.logFilePath === fallback);
  if (!stuckOnWindows && !nothingChosen && !firstRun) return null;
  const hit = await findLinuxGameRoot(deps);
  if (!hit) return { found: false, logPath: fallback };
  const withLog = hit.channels.find((c) => c.hasLog) ?? hit.channels[0];
  return { found: true, root: hit.root, logPath: withLog.logPath, source: hit.source };
}
