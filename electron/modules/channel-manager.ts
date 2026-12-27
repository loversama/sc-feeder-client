/**
 * Electron glue for Star Citizen channels: settings (gameRoot + legacy logFilePath), the channel
 * tracker (which channel is active) and the "active Game.log" every other module follows through
 * config-manager's getCurrentLogPath().
 */
import * as logger from './logger';
import { DEFAULT_LOG_FILE_PATH, getGameRoot, getStoredLogPath, isGameRootMigrated, setActiveLogPath, setGameRoot, setLogPath } from './config-manager';
import {
  ChannelTracker,
  baseName,
  discoverChannels,
  migrateGameRoot,
  normalizeRootSelection,
  pathFor,
  singleFileChannel,
  type ChannelInfo,
} from './game-channels';

import os from 'node:os';
import { existsSync, readFileSync } from 'node:fs';
import { findWindowsGame } from './windows-game-paths';
import { linuxSettingsFix } from './linux-game-paths';

const MODULE_NAME = 'Channels';

let tracker: ChannelTracker | null = null;
const activeListeners: Array<(c: ChannelInfo, prev: string | null) => void> = [];

let ready = false;
export function channelsReady(): boolean {
  return ready;
}

export function getChannelTracker(): ChannelTracker | null {
  return tracker;
}

/** Called when the active channel changes after start-up (log-watcher switches to its Game.log). */
export function onActiveChannelChange(fn: (c: ChannelInfo, prev: string | null) => void): void {
  activeListeners.push(fn);
}

/** Channel folder name of the legacy single logFilePath (LIVE for the default install). */
export function legacyChannelName(): string {
  const p = pathFor(getStoredLogPath());
  return p.basename(p.dirname(getStoredLogPath())) || 'LIVE';
}

/** Name used to tag uploads for the active Game.log. */
export function getActiveChannelName(): string {
  return tracker?.active ?? legacyChannelName();
}

/** The root already said to hold nothing: said once, not at every look. */
let saidEmpty: string | null = null;

/** False: neither the Game.log nor any game folder we watch is on the disk, so nothing of the game can be read. */
export function gameFolderFound(): boolean {
  if (!ready) return true; // not looked yet
  return existsSync(tracker?.activeChannel?.logPath ?? getStoredLogPath()) || (tracker?.channels ?? []).some((c) => existsSync(c.dir));
}

async function discover(): Promise<ChannelInfo[]> {
  const root = getGameRoot();
  if (root) {
    const list = await discoverChannels(root);
    if (list.length) {
      saidEmpty = null;
      return list;
    }
    if (saidEmpty !== root) logger.warn(MODULE_NAME, `No Star Citizen channels found in ${root}; using ${getStoredLogPath()}`);
    saidEmpty = root;
  }
  return singleFileChannel(getStoredLogPath());
}

/** One-time migration of the old single-path setting to a game root. */
export async function migrateChannelSettings(): Promise<void> {
  if (process.platform === 'linux') {
    const fix = await linuxSettingsFix({ gameRoot: getGameRoot(), migrated: isGameRootMigrated(), logFilePath: getStoredLogPath() }, { home: os.homedir(), env: process.env });
    if (fix?.found) {
      setGameRoot(fix.root);
      setLogPath(fix.logPath);
      logger.info(MODULE_NAME, `Star Citizen found under Wine (${fix.source}): ${fix.root}`);
      return;
    }
    if (fix) {
      setGameRoot('');
      setLogPath(fix.logPath);
      logger.warn(MODULE_NAME, 'Star Citizen was not found in the usual Wine, Lutris, Steam (Proton), Bottles or Heroic folders. Choose your Star Citizen folder in Settings.');
      return;
    }
  }
  if (isGameRootMigrated()) return;
  const root = await migrateGameRoot(getStoredLogPath());
  setGameRoot(root ?? '');
  logger.info(MODULE_NAME, root ? `Game root derived from the log path: ${root}` : 'Non-standard log path: staying in single-file mode');
}

/** Windows, and no folder of the player's own choosing: still the default, or the chosen one holds no game. */
async function findOnWindows(): Promise<void> {
  if (process.platform !== 'win32') return;
  const root = getGameRoot();
  const logPath = getStoredLogPath();
  const untouched = logPath === DEFAULT_LOG_FILE_PATH && (!root || root === pathFor(logPath).dirname(pathFor(logPath).dirname(logPath)));
  if (!untouched && (existsSync(logPath) || (root && (await discoverChannels(root)).length))) return;
  let launcherLog: string | null = null;
  try {
    launcherLog = readFileSync(pathFor(logPath).join(process.env.APPDATA ?? '', 'rsilauncher', 'logs', 'log.log'), 'utf8').slice(-2_000_000);
  } catch {
    /* no launcher log: the usual folders still */
  }
  const found = await findWindowsGame({ launcherLog });
  if (!found) return void logger.warn(MODULE_NAME, 'Star Citizen was not found in the usual folders. Choose your Star Citizen folder in Settings.');
  if (found.root === root) return;
  setGameRoot(found.root);
  setLogPath(found.logPath);
  logger.info(MODULE_NAME, `Star Citizen found: ${found.root}`);
}

/**
 * Start tracking channels and pick the initial active one (no notification: the caller reads the
 * log itself). Safe to call again after the root changed.
 */
export async function initChannels(opts: { reset?: boolean } = {}): Promise<ChannelInfo | null> {
  await migrateChannelSettings();
  await findOnWindows();
  if (!tracker) {
    tracker = new ChannelTracker({ discover, log: (l, m) => logger[l === 'debug' ? 'debug' : l](MODULE_NAME, m) });
    tracker.onActive((c, prev) => {
      setActiveLogPath(c.logPath);
      for (const fn of activeListeners) {
        try {
          fn(c, prev);
        } catch (err) {
          logger.warn(MODULE_NAME, `active-channel listener failed: ${err}`);
        }
      }
    });
    tracker.start();
  }
  if (opts.reset) tracker.reset();
  const active = await tracker.poll({ force: true, emit: false });
  setActiveLogPath(active?.logPath ?? null);
  ready = true;
  return active;
}

export function stopChannels(): void {
  tracker?.stop();
}

export type ChannelsState = {
  mode: 'root' | 'single';
  root: string;
  logPath: string;
  active: string | null;
  channels: Array<Pick<ChannelInfo, 'name' | 'dir' | 'logPath' | 'hasLog' | 'mtimeMs' | 'size'> & { active: boolean }>;
  /** Neither the Game.log nor a game folder is on the disk: ask for the folder. */
  notFound: boolean;
};

export function getChannelsState(): ChannelsState {
  const root = getGameRoot();
  const active = tracker?.active ?? null;
  const logPath = tracker?.activeChannel?.logPath ?? getStoredLogPath();
  return {
    mode: root ? 'root' : 'single',
    root,
    logPath,
    notFound: !gameFolderFound(),
    active,
    channels: (tracker?.channels ?? []).map((c) => ({ name: c.name, dir: c.dir, logPath: c.logPath, hasLog: c.hasLog, mtimeMs: c.mtimeMs, size: c.size, active: c.name === active })),
  };
}

/** Use a folder picked in the UI as game root (or a channel folder inside it). */
export async function selectGameRoot(picked: string): Promise<{ ok: boolean; root?: string; channels?: string[]; error?: string }> {
  const { root, channels, singleFile } = await normalizeRootSelection(picked);
  if (singleFile) {
    setGameRoot('');
    setLogPath(singleFile);
    return { ok: true, root: '', channels: channels.map((c) => c.name) };
  }
  if (!channels.length) return { ok: false, error: `No Star Citizen channel (a folder with Game.log, Bin64 or StarCitizen_Launcher) found in ${baseName(picked) || picked}` };
  setGameRoot(root);
  logger.info(MODULE_NAME, `Game root set to ${root} (${channels.map((c) => c.name).join(', ')})`);
  return { ok: true, root, channels: channels.map((c) => c.name) };
}

/** Back to single-file mode (non-standard layouts): only the stored logFilePath is used. */
export function useSingleFileMode(): void {
  setGameRoot('');
}
