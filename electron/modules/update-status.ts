/** Keeps the update status in one place and tells the settings window, so About can show and drive it. */
import { app, ipcMain } from 'electron';
import { autoUpdater } from 'electron-updater';
import { nextUpdateStatus, type UpdateSignal, type UpdateStatus } from '../../shared/update-state';
import { senderIsOwnPage } from './site-guard';
import { getSettingsWindow } from './window-manager';
import * as logger from './logger';

const MODULE_NAME = 'UpdateStatus';
let status: UpdateStatus = { state: 'idle' };

function signal(e: UpdateSignal): UpdateStatus {
  status = nextUpdateStatus(status, e);
  const w = getSettingsWindow();
  if (w && !w.isDestroyed()) w.webContents.send('updates:status', status);
  return status;
}

export function registerUpdateStatus(): void {
  autoUpdater.on('checking-for-update', () => signal({ kind: 'check' }));
  autoUpdater.on('update-not-available', () => signal({ kind: 'none', at: Date.now() }));
  autoUpdater.on('update-available', (i) => signal({ kind: 'found', version: i.version, at: Date.now(), autoDownload: autoUpdater.autoDownload }));
  autoUpdater.on('download-progress', (p) => signal({ kind: 'progress', percent: p.percent }));
  autoUpdater.on('update-downloaded', (i) => signal({ kind: 'downloaded', version: i.version }));
  autoUpdater.on('error', () => signal({ kind: 'error' }));

  ipcMain.handle('updates:get', (e) => (senderIsOwnPage(e) ? status : null));
  ipcMain.handle('updates:check', async (e) => {
    if (!senderIsOwnPage(e)) return null;
    if (!app.isPackaged) return signal({ kind: 'unsupported' });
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
