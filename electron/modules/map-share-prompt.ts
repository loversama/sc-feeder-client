/**
 * The one-time question about showing the player on the VOIDLOG map (rules: shared/map-share-prompt.ts).
 * Offered as a banner in the feed window, or in the big window while the feed isn't open (never a dialog over
 * the game), once the player's telemetry is live and their sharing settings are read. It never changes a setting: "Choose…" only opens Settings > Sharing.
 */
import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import * as logger from './logger';
import { store } from './config-manager';
import { createSettingsWindow, getMainWindow, getSettingsWindow, getWebContentWindow } from './window-manager';
import { answerMapSharePrompt, mapSharePromptDue, mapSharePromptIn, readMapSharePromptState, type MapSharePromptAnswer } from '../../shared/map-share-prompt';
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
  push();
}

const usable = (w: BrowserWindow | null) => (w && !w.isDestroyed() ? w : null);
const feedOpen = () => !!usable(getMainWindow())?.isVisible();
const followed = new WeakSet<BrowserWindow>();

/** One question: both windows are told what they show of it, also when the feed is closed or opened. */
function push(): void {
  const feed = usable(getMainWindow());
  if (feed && !followed.has(feed)) {
    followed.add(feed);
    feed.on('show', push);
    feed.on('hide', push);
  }
  feed?.webContents.send('map-share-prompt', offered);
  usable(getWebContentWindow())?.webContents.send('map-share-prompt', mapSharePromptIn('big', offered, feedOpen()));
}

/** Which of the two windows asks, if it is one of them. */
const from = (e: IpcMainInvokeEvent): 'feed' | 'big' | null =>
  e.sender.id === usable(getMainWindow())?.webContents.id ? 'feed' : e.sender.id === usable(getWebContentWindow())?.webContents.id ? 'big' : null;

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
  // A window asks on load (it may have missed the push while it was starting).
  ipcMain.handle('map-share-prompt:get', (e) => {
    const where = from(e);
    if (offered) push(); // also follows a feed that didn't exist at the offer
    return !!where && mapSharePromptIn(where, offered, feedOpen());
  });
  ipcMain.handle('map-share-prompt:answer', (e, answer: unknown) => {
    if (!from(e) || !offered || (answer !== 'choose' && answer !== 'later')) return false;
    store.set(KEY as any, answerMapSharePrompt(state(), answer as MapSharePromptAnswer, Date.now()) as any);
    offered = false;
    push();
    if (answer === 'choose') openSharing();
    return true;
  });
}
