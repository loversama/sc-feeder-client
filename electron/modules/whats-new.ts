/**
 * The What's new page of a version (words: shared/whats-new). It comes by itself once per version, in the big
 * window, when that window is opened and the game isn't running; with the game running it waits for the next time.
 * It never opens or focuses a window. Always there again under Settings > About.
 */
import { app, ipcMain } from 'electron';
import * as logger from './logger';
import { store } from './config-manager';
import { firstStart } from './first-start';
import { diagnoseGame, isGameRunning } from './game-state';
import { leaveNews, mainOpened, onMainShown, openMainView, showNews } from './main-view';
import { senderIsOwnPage } from './site-guard';
import { createSettingsWindow, getSettingsWindow } from './window-manager';
import { releaseFor, whatsNewDue } from '../../shared/whats-new';

const MODULE_NAME = 'WhatsNew';
const KEY = 'whatsNewSeen';
const seen = () => String(store.get(KEY) ?? '');
let asking = false;

function openSettingsAt(category: string, anchor = ''): boolean {
  const existing = getSettingsWindow();
  const w = existing ?? createSettingsWindow();
  if (!w) return false;
  const show = () => w.webContents.send('settings:show', { category, anchor });
  if (existing && !w.webContents.isLoading()) show();
  else w.webContents.once('did-finish-load', show);
  w.focus();
  return true;
}

async function offer(): Promise<void> {
  if (asking || !whatsNewDue(app.getVersion(), seen()) || isGameRunning()) return;
  asking = true;
  try {
    const at = mainOpened();
    // Asked afresh: before the first look "not running" says nothing. Not known counts as running.
    const game = await diagnoseGame();
    if (game.running || game.error) return void logger.info(MODULE_NAME, `Waits: ${game.running ? 'the game is running' : 'could not check for the game'}`);
    // Closed, hidden or already on another page meanwhile: next time.
    if (at === null || mainOpened() !== at || !showNews()) return;
    store.set(KEY, app.getVersion());
    logger.info(MODULE_NAME, `Showing the news of ${app.getVersion()}`);
  } catch (err) {
    logger.warn(MODULE_NAME, `Could not offer the news: ${err}`);
  } finally {
    asking = false;
  }
}

export function registerWhatsNew(): void {
  // New here: everything is new, there is nothing to tell apart.
  if (firstStart) store.set(KEY, app.getVersion());
  onMainShown(() => void offer());
  ipcMain.handle('whats-new:open', (e) => {
    if (!senderIsOwnPage(e) || !releaseFor(app.getVersion())) return false;
    store.set(KEY, app.getVersion());
    return openMainView('whats-new');
  });
  ipcMain.handle('whats-new:done', (e) => senderIsOwnPage(e) && leaveNews());
  ipcMain.handle('whats-new:earlier', (e) => senderIsOwnPage(e) && openSettingsAt('about'));
  ipcMain.handle('whats-new:looks', (e) => senderIsOwnPage(e) && openSettingsAt('general', 'appearance'));
}
