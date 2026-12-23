/**
 * Is the player in a party in the game? Asked of the server, whether or not the overlay is on. Drives the
 * overlay's own choice of party or org, and the one line shown before party sharing starts by default.
 */
import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import * as logger from './logger';
import { isInGameParty, setInGameParty } from './party-state';
import { sendPartySnapshot } from './party-snapshot';
import { getAuthStatus } from './auth-manager';
import { getBodycamSettings } from './bodycam-manager';
import { getServerLink } from './server-connection';
import { answerPartyAll, getSharing, seePartyNotice, setSharing, type SharingResult } from './sharing';
import { createSettingsWindow, getMainWindow, getSettingsWindow, surfaceFeed } from './window-manager';
import { isGameParty, offerFor, declineSteps, untilSaved, PARTY_LINE_TEXT, type Offer, type PartyLine, type Sent } from '../../shared/party-default';

const MODULE_NAME = 'PartyWatch';

let due: Offer | null = null;
/** Counts sign-outs: a "Don't share" still being sent belongs to the account that pressed it. */
let account = 0;
let started = false;
let onChange: () => void = () => {};

function setParty(next: boolean): void {
  if (next === isInGameParty()) return;
  setInGameParty(next);
  onChange();
  if (next) void offerNotice();
  else offer(null);
}

function offer(line: Offer | null): void {
  due = line;
  if (line) surfaceFeed(); // it says what a party sees: not to sit unread in a closed window
  const w = getMainWindow();
  if (w && !w.isDestroyed()) w.webContents.send('party-notice', line);
}

/** A server from before the notice has neither flag: nothing is shown and nothing changes. */
async function offerNotice(): Promise<void> {
  const r = await getSharing();
  const line = r.ok ? offerFor(r.sharing, isInGameParty()) : null;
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

/** An open Settings window reads the boxes again. */
function sharingChanged(): void {
  const w = getSettingsWindow();
  if (w && !w.isDestroyed()) w.webContents.send('sharing:changed');
}

/** The window names the line it shows: the flags it came from have changed since. */
function asOffer(x: unknown): Offer | null {
  if (typeof x === 'string') return x in PARTY_LINE_TEXT ? (x as PartyLine) : null;
  const o = x as { kind?: unknown; orgs?: unknown; text?: unknown } | null;
  return o && (o.kind === 'new' || o.kind === 'more') ? { kind: o.kind, orgs: o.orgs === true, text: String(o.text ?? '') } : null;
}

/** "Don't share": both calls at once, each sent again until the server has it. */
function sendDecline(shown: Offer): Promise<boolean> {
  const { answer, patch } = declineSteps(shown);
  const mine = account;
  const send = (call: () => Promise<SharingResult>) => async (): Promise<Sent> => {
    if (mine !== account) return 'stop';
    const r = await call();
    if (r.ok) return 'ok';
    logger.warn(MODULE_NAME, `"Don't share" not saved yet (${r.reason})`);
    return r.reason === 'failed' ? 'retry' : 'stop';
  };
  const sends = [...(answer ? [send(() => answerPartyAll({ decline: true }))] : []), ...(patch ? [send(() => setSharing(patch))] : [])];
  return untilSaved(sends, (ms) => new Promise((r) => setTimeout(r, ms)));
}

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
    account++;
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
    const r = typeof due === 'string' ? await seePartyNotice(due !== 'old') : await answerPartyAll(due.orgs ? { orgs: true } : {});
    if (!r.ok) logger.warn(MODULE_NAME, `The party line was shown but the server was not told (${r.reason})`);
    else sharingChanged();
    return r.ok;
  });
  /** "Don't share": saved as the player's own choice. Answers what is true now, or null when it was not saved. */
  // The window names the line it shows: it can still be up after the party it was offered for is gone.
  ipcMain.handle('party-notice:decline', async (e, line: unknown) => {
    const shown = asOffer(line);
    if (!fromMainWindow(e) || !shown) return null;
    const saved = await sendDecline(shown);
    sharingChanged();
    if (!saved) return null;
    due = null;
    // the words to show: only this process knows whether the body cam is on for the party
    const cam = getBodycamSettings();
    return declineSteps(shown, cam.enabled && cam.party === true).text;
  });
  ipcMain.handle('party-notice:close', (e, open: unknown) => {
    if (!fromMainWindow(e)) return false;
    due = null;
    if (open === true) openSharing();
    return true;
  });
}
