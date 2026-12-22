/**
 * Is the player in a party in the game? Asked of the server, whether or not the overlay is on. Drives the
 * overlay's own choice of party or org, and the one line shown before party sharing starts by default.
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as logger from './logger';
import { isInGameParty, setInGameParty } from './party-state';
import { sendPartySnapshot } from './party-snapshot';
import { getAuthStatus } from './auth-manager';
import { getServerLink } from './server-connection';
import { getSharing, seePartyNotice, setSharing } from './sharing';
import { createSettingsWindow, getMainWindow, getSettingsWindow } from './window-manager';
import { isGameParty, noticeToOffer, declineFor, type PartyLine } from '../../shared/party-default';

const MODULE_NAME = 'PartyWatch';

let due: PartyLine | null = null;
let started = false;
let onChange: () => void = () => {};

function setParty(next: boolean): void {
  if (next === isInGameParty()) return;
  setInGameParty(next);
  onChange();
  if (next) void offerNotice();
  else offer(null);
}

function offer(line: PartyLine | null): void {
  due = line;
  const w = getMainWindow();
  if (w && !w.isDestroyed()) w.webContents.send('party-notice', line);
}

/** A server from before the notice has neither flag: nothing is shown and nothing changes. */
async function offerNotice(): Promise<void> {
  const r = await getSharing();
  const line = r.ok ? noticeToOffer(r.sharing, isInGameParty()) : null;
  if (line) offer(line);
}

function check(): void {
  if (!getAuthStatus().isAuthenticated) return setParty(false);
  getServerLink().sendWithAck('overlay_party', { action: 'get' }, (ack: any) => {
    if (ack?.ok) setParty(isGameParty(ack.party));
  });
}

const fromMainWindow = (e: IpcMainInvokeEvent) => {
  const w = getMainWindow();
  return !!w && !w.isDestroyed() && e.sender.id === w.webContents.id;
};

function openSharing(): void {
  const existing = getSettingsWindow();
  const w = existing ?? createSettingsWindow();
  if (!w) return;
  const show = () => w.webContents.send('settings:show', { category: 'sharing' });
  if (existing && !w.webContents.isLoading()) show();
  else w.webContents.once('did-finish-load', show);
  w.focus();
}

export function initPartyWatch(changed: () => void): void {
  if (started) return;
  started = true;
  onChange = changed;
  const link = getServerLink();
  link.on('authenticated', check);
  link.on('authenticated', () => void offerNotice()); // gear: due for an org too, party or not
  // A moment later: the log watcher has picked the active channel's Game.log by then.
  link.on('authenticated', () => void setTimeout(() => void sendPartySnapshot(), 3000));
  link.on('unauthenticated', () => {
    setParty(false);
    offer(null);
  });
  link.onServer('overlay_party_available', check);
  // The room's own news: gone, or another party.
  link.onServer('overlay_party', check);
  ipcMain.handle('party-notice:get', (e) => fromMainWindow(e) && due);
  /** The line is on screen: from now the server's party default applies. Safe to repeat. */
  ipcMain.handle('party-notice:shown', async (e) => {
    if (!fromMainWindow(e) || !due) return false;
    const r = await seePartyNotice(due !== 'old');
    if (!r.ok) logger.warn(MODULE_NAME, `The party line was shown but the server was not told (${r.reason})`);
    return r.ok;
  });
  /** "Don't share": saved as the player's own choice. Answers true, or null when it was not saved. */
  // The window names the line it shows: it can still be up after the party it was offered for is gone.
  ipcMain.handle('party-notice:decline', async (e, line: unknown) => {
    if (!fromMainWindow(e) || (line !== 'all' && line !== 'gear' && line !== 'old')) return null;
    const r = await setSharing(declineFor(line).patch);
    if (!r.ok) return null;
    due = null;
    return true;
  });
  ipcMain.handle('party-notice:close', (e, open: unknown) => {
    if (!fromMainWindow(e)) return false;
    due = null;
    if (open === true) openSharing();
    return true;
  });
}
