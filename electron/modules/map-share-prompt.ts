/**
 * The one-time question about showing the player on the VOIDLOG map (rules: shared/map-share-prompt.ts).
 * Offered as a banner in the main window (never a dialog over the game) once the player's telemetry is live and
 * their sharing settings are read. It never changes a setting: "Choose…" only opens Settings > Sharing.
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as logger from './logger';
import { store } from './config-manager';
import { createSettingsWindow, getMainWindow, getSettingsWindow } from './window-manager';
import { answerMapSharePrompt, mapSharePromptDue, readMapSharePromptState, type MapSharePromptAnswer } from '../../shared/map-share-prompt';
import type { Sharing } from './sharing';

const MODULE_NAME = 'MapSharePrompt';
const KEY = 'mapSharePrompt';
let offered = false;

const state = () => readMapSharePromptState(store.get(KEY as any));

/** The game streams and the sharing settings were just read: ask, if it is due. */
export function maybeOfferMapShare(sharing: Sharing | null, now = Date.now()): void {
  if (offered || !mapSharePromptDue(state(), sharing, now)) return;
  offered = true;
  logger.info(MODULE_NAME, 'Offering the map sharing question');
  getMainWindow()?.webContents.send('map-share-prompt', true);
}

const fromMainWindow = (e: IpcMainInvokeEvent) => {
  const w = getMainWindow();
  return !!w && !w.isDestroyed() && e.sender.id === w.webContents.id;
};

/** Settings opens on Sharing with the "Location and travel" column highlighted. */
function openSharing(): void {
  const existing = getSettingsWindow();
  const w = existing ?? createSettingsWindow();
  if (!w) return;
  const show = () => w.webContents.send('settings:show', { category: 'sharing', highlight: 'location' });
  if (existing && !w.webContents.isLoading()) show();
  else w.webContents.once('did-finish-load', show);
  w.focus();
}

export function registerMapSharePrompt(): void {
  // The main window asks on load (it may have missed the push while it was starting).
  ipcMain.handle('map-share-prompt:get', (e) => fromMainWindow(e) && offered);
  ipcMain.handle('map-share-prompt:answer', (e, answer: unknown) => {
    if (!fromMainWindow(e) || !offered || (answer !== 'choose' && answer !== 'later')) return false;
    store.set(KEY as any, answerMapSharePrompt(state(), answer as MapSharePromptAnswer, Date.now()) as any);
    offered = false;
    if (answer === 'choose') openSharing();
    return true;
  });
}
