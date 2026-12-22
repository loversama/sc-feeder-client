/**
 * VOIDLOG started while the game was already running: the server never saw the lines that say who is in the
 * party. Send them once per start and account (`party_snapshot`, lines: shared/party-snapshot.ts). Live uploads
 * carry every line, so a game started later needs nothing. A server without the event ignores it.
 */
import fs from 'node:fs';
import readline from 'node:readline';
import * as logger from './logger';
import { getAuthStatus } from './auth-manager';
import { getCurrentLogPath } from './config-manager';
import { diagnoseGame, isGameRunning } from './game-state';
import { getServerLink } from './server-connection';
import { partySnapshot } from '../../shared/party-snapshot';

const MODULE_NAME = 'PartySnapshot';
const sentFor = new Set<string>();

export async function sendPartySnapshot(): Promise<void> {
  const user = getAuthStatus();
  const id = String(user.userId ?? '');
  if (!user.isAuthenticated || !id || sentFor.has(id)) return;
  sentFor.add(id);
  try {
    if (!isGameRunning() && !(await diagnoseGame()).running) return;
    const collect = partySnapshot();
    for await (const line of readline.createInterface({ input: fs.createReadStream(getCurrentLogPath(), 'utf8'), crlfDelay: Infinity })) collect.line(line);
    const lines = collect.result();
    if (!lines.length) return;
    const link = getServerLink();
    if (!link.sendWithAck('party_snapshot', { lines }, (ack) => logger.info(MODULE_NAME, `Party lines ${ack?.ok ? 'taken' : 'refused'}`))) {
      sentFor.delete(id);
      return;
    }
    logger.info(MODULE_NAME, `Sent ${lines.length} party lines from the current Game.log`);
  } catch (err) {
    sentFor.delete(id);
    logger.warn(MODULE_NAME, `Party lines not sent: ${(err as Error).message}`);
  }
}
