/**
 * The lines of the running game's log that say who is in the party (`party_snapshot`, lines: shared/party-snapshot.ts),
 * sent on every sign-in to the server: VOIDLOG may have started after the game, and a live line sent while the server
 * was restarting is lost without anybody noticing (log uploads are not acknowledged). A server without the event
 * ignores it.
 */
import fs from 'node:fs';
import readline from 'node:readline';
import * as logger from './logger';
import { getAuthStatus } from './auth-manager';
import { getCurrentLogPath, getOfflinePeriods } from './config-manager';
import { onlineLines } from '../../shared/offline-periods';
import { diagnoseGame, isGameRunning } from './game-state';
import { getServerLink } from './server-connection';
import { partySnapshot } from '../../shared/party-snapshot';

const MODULE_NAME = 'PartySnapshot';
/** The server takes one per account in this time. */
const EVERY_MS = 31_000;
const sentAt = new Map<string, number>();
let again: NodeJS.Timeout | null = null;

export async function sendPartySnapshot(): Promise<void> {
  const user = getAuthStatus();
  const id = String(user.userId ?? '');
  if (!user.isAuthenticated || !id) return;
  const wait = (sentAt.get(id) ?? -Infinity) + EVERY_MS - Date.now();
  if (wait > 0) {
    // signed in again soon after: once the server will take it
    again ??= setTimeout(() => ((again = null), void sendPartySnapshot()), wait);
    return;
  }
  sentAt.set(id, Date.now());
  try {
    if (!isGameRunning() && !(await diagnoseGame()).running) return;
    const collect = partySnapshot();
    for await (const line of readline.createInterface({ input: fs.createReadStream(getCurrentLogPath(), 'utf8'), crlfDelay: Infinity })) collect.line(line);
    const lines = collect.result().filter((l) => onlineLines(l, getOfflinePeriods(), false).text !== '');
    if (!lines.length) return;
    const link = getServerLink();
    if (!link.sendWithAck('party_snapshot', { lines }, (ack) => logger.info(MODULE_NAME, `Party lines ${ack?.ok ? 'taken' : 'refused'}`))) {
      sentAt.delete(id);
      return;
    }
    logger.info(MODULE_NAME, `Sent ${lines.length} party lines from the current Game.log`);
  } catch (err) {
    sentAt.delete(id);
    logger.warn(MODULE_NAME, `Party lines not sent: ${(err as Error).message}`);
  }
}
