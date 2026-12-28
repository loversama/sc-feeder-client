/** Keeps the update status in one place and tells the settings window, so About can show and drive it. */
import { isTestBuild } from './test-build';
import { app, ipcMain, net } from 'electron';
import { autoUpdater } from 'electron-updater';
import { nextUpdateStatus, type UpdateSignal, type UpdateStatus } from '../../shared/update-state';
import { releasesFrom, type ReleaseNotes } from '../../shared/release-notes';
import { senderIsOwnPage } from './site-guard';
import { getMainWindow, getSettingsWindow } from './window-manager';
import * as logger from './logger';
import { stopLocal3d } from './local3d-stop';

const MODULE_NAME = 'UpdateStatus';
let status: UpdateStatus = { state: 'idle' };

function signal(e: UpdateSignal): UpdateStatus {
  status = nextUpdateStatus(status, e);
  const w = getSettingsWindow();
  if (w && !w.isDestroyed()) w.webContents.send('updates:status', status);
  return status;
}

const RELEASES_URL = 'https://api.github.com/repos/loversama/sc-feeder-client/releases?per_page=30';
/** A good answer is kept this long: GitHub allows 60 unsigned requests an hour from one address. */
const RELEASES_KEEP_MS = 60 * 60_000;
let releases: { at: number; list: ReleaseNotes[] } | null = null;

/** The published release notes, for About. The last good list when GitHub does not answer; null with none. */
async function releaseNotes(): Promise<ReleaseNotes[] | null> {
  if (releases && Date.now() - releases.at < RELEASES_KEEP_MS) return releases.list;
  try {
    const res = await net.fetch(RELEASES_URL, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'VOIDLOG' }, credentials: 'omit', signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const list = releasesFrom(await res.json());
    if (list.length) releases = { at: Date.now(), list };
  } catch (err) {
    logger.warn(MODULE_NAME, `Could not load the release notes: ${err instanceof Error ? err.message : err}`);
  }
  return releases?.list ?? null;
}

export function registerUpdateStatus(): void {
  autoUpdater.on('checking-for-update', () => signal({ kind: 'check' }));
  autoUpdater.on('update-not-available', () => signal({ kind: 'none', at: Date.now() }));
  autoUpdater.on('update-available', (i) => signal({ kind: 'found', version: i.version, at: Date.now(), autoDownload: autoUpdater.autoDownload }));
  autoUpdater.on('download-progress', (p) => signal({ kind: 'progress', percent: p.percent, at: Date.now() }));
  autoUpdater.on('update-downloaded', (i) => signal({ kind: 'downloaded', version: i.version }));
  // An error while installing is the install's: electron-updater has no event of its own for it.
  autoUpdater.on('error', () => (installing ? void installFailed() : void signal({ kind: 'error' })));

  ipcMain.handle('updates:get', (e) => (senderIsOwnPage(e) ? status : null));
  ipcMain.handle('updates:releases', (e) => (senderIsOwnPage(e) ? releaseNotes() : null));
  ipcMain.handle('updates:check', async (e) => {
    if (!senderIsOwnPage(e)) return null;
    if (!updatesSupported()) return signal({ kind: 'unsupported' });
    if (status.state === 'checking' || status.state === 'downloading' || status.state === 'ready') return status;
    signal({ kind: 'check' });
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      logger.warn(MODULE_NAME, `Update check failed: ${err instanceof Error ? err.message : err}`);
      signal({ kind: 'error' });
    }
    return status;
  });
}

/** Self-update works in the installed app; on Linux only when running from the AppImage (it replaces that file). */
export function updatesSupported(): boolean {
  return app.isPackaged && !isTestBuild() && !(process.platform === 'linux' && !process.env.APPIMAGE);
}

let installing = false;
let installTimer: ReturnType<typeof setTimeout> | undefined;

/** The app stays: say so, and put back what was set for leaving, so that another try (or a new download) works. */
async function installFailed(): Promise<void> {
  installing = false;
  clearTimeout(installTimer);
  signal({ kind: 'install-failed' });
  const { setIsQuitting } = await import('./app-lifecycle');
  const { noteStaying } = await import('./window-places');
  setIsQuitting(false);
  noteStaying();
}

/** For the failures electron-updater does not report itself (app-main.ts passes its own on). */
function tellBanner(why: string): void {
  const w = getMainWindow();
  if (w && !w.isDestroyed()) w.webContents.send('update-error', why);
}

/**
 * "Restart and update". electron-updater quits the app itself and runs the installer, which starts VOIDLOG
 * again afterwards. We must not close the windows first: that starts an ordinary quit, which installs
 * silently without the restart, and the explicit install is then ignored ("quitAndInstallCalled is set").
 */
export async function installUpdateNow(): Promise<void> {
  if (installing) return;
  installing = true;
  try {
    const { setIsQuitting } = await import('./app-lifecycle');
    const { noteEnding } = await import('./window-places');
    setIsQuitting(true); // windows that hide to the tray on close now really close
    noteEnding(); // the windows that are open now come back after the update
    logger.info(MODULE_NAME, 'Installing the update and restarting');
    // the 3D helper is a program in the app's folder: it must not be running while that is replaced
    await stopLocal3d();
    autoUpdater.quitAndInstall(false, true);
  } catch (err) {
    logger.error(MODULE_NAME, `Could not install the update: ${err instanceof Error ? err.message : err}`);
    tellBanner('The update could not be installed.');
    await installFailed();
  }
  // If nothing happened within 20 s, say so instead of leaving the player waiting.
  if (!installing) return; // already failed and said
  installTimer = setTimeout(() => {
    logger.error(MODULE_NAME, 'The update did not start within 20 s');
    tellBanner('The update did not start.');
    void installFailed();
  }, 20_000);
  installTimer.unref?.();
}
