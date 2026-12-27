import EventEmitter from 'events';
import { io } from 'socket.io-client';
import * as logger from './logger';
import {
  getAuthStatus,
  getAccessToken,
  getGuestToken,
  getPersistedClientId,
  refreshToken,
  setGuestToken,
  clearGuestToken,
  getRefreshToken,
} from './auth-manager';
import { getMainWindow } from './window-manager';
import { processKillEvent, setSuppressRendererUpdates } from './event-processor';
import { FeedCatchUp } from './feed-catch-up';
import { getFeedCaughtUp, setFeedCaughtUp } from './config-manager';
import { getCurrentUsername } from './log-parser';
import { serverEventToClient } from '../../shared/feed-events';
import { SERVER_URL } from './server-config';
import { countLogUpload, countTelemetryUpload, countDropped, pushDebugEvent } from './telemetry/debug-bus';
import type { TelemetryUploadPayload } from './telemetry/telemetry-service';
import { ServerLink, makePrepareAuth, type LinkSocket, type LinkStatus } from './server-link';

const MODULE_NAME = 'ServerConnection';

/** Refresh the access token when it expires within this window (the server checks it at handshake). */
const TOKEN_MIN_VALIDITY_MS = 60_000;
/** Log chunks kept while offline (oldest dropped first). */
const MAX_BUFFERED_CHUNKS = 2000;

/**
 * Connection events for the rest of the app:
 *  - 'authenticated'   the server accepted this client (fresh socket or after a reconnect); uploads resume
 *  - 'unauthenticated' the authenticated socket was lost
 *  - 'connected' / 'reconnected' (legacy names, emitted together with 'authenticated')
 */
const connectionEvents = new EventEmitter();
let everAuthenticated = false;

/** Credentials for the next handshake (see makePrepareAuth). */
const prepareAuth = makePrepareAuth({
  getAccessToken,
  hasUserSession: () => !!getRefreshToken(),
  refresh: async () => !!(await refreshToken()),
  getGuestToken,
  clearGuestToken,
  minValidityMs: TOKEN_MIN_VALIDITY_MS,
  log: (level, msg) => logger[level](MODULE_NAME, msg),
});

// Assume production by default, only use the development path if explicitly set
const socketPath = process.env.NODE_ENV === 'development' ? '/socket.io/' : '/production/socket.io/';

const link = new ServerLink({
  url: `${SERVER_URL}/client`,
  path: socketPath,
  io: (url, opts) => io(url, opts) as unknown as LinkSocket,
  prepareAuth,
  onGuestToken: (token) => setGuestToken(token),
  identity: () => ({ clientId: getPersistedClientId() }),
  log: (level, msg) => logger[level](MODULE_NAME, msg),
});

function sendConnectionStatus(status: LinkStatus, attempts: number, nextDelay?: number) {
  logger.info(MODULE_NAME, `Connection status update: ${status} (attempts: ${attempts}${nextDelay !== undefined ? `, nextDelay: ${nextDelay}ms` : ''})`);
  getMainWindow()?.webContents.send('connection-status-changed', status, attempts, nextDelay);
}

link.on('status', (status: LinkStatus, _prev: LinkStatus, attempt: number) => sendConnectionStatus(status, attempt));
link.on('reconnect-scheduled', (attempt: number, delay: number) => sendConnectionStatus('disconnected', attempt, delay));
link.on('authenticated', () => {
  connectionEvents.emit(everAuthenticated ? 'reconnected' : 'connected');
  everAuthenticated = true;
  connectionEvents.emit('authenticated');
  flushLogBuffer();
  void catchUp.connected().then((n) => { if (n) logger.info(MODULE_NAME, `Feed: ${n} events from while VOIDLOG was closed or offline`); });
});
link.on('unauthenticated', () => {
  catchUp.disconnected();
  connectionEvents.emit('unauthenticated');
});

const catchUp = new FeedCatchUp({
  userId: () => { const s = getAuthStatus(); return s.isAuthenticated ? s.userId : null; },
  ask: (since) => link.ask('missed_events', { since }),
  caughtUp: getFeedCaughtUp,
  setCaughtUp: setFeedCaughtUp,
  take: (event) => handleProcessedServerEvent(event, true),
  hold: setSuppressRendererUpdates,
  reload: () => getMainWindow()?.webContents.send('feed-reload'),
});

type UploadHooks = { onSent?: () => void; onDropped?: () => void };
let logChunkBuffer: Array<{ chunk: string; channel?: string } & UploadHooks> = []; // chunks waiting for an authenticated socket (tagged with their game channel)
let flushing = false;

export function connectToServer(): void {
  if (!getAccessToken() && !getGuestToken() && !getRefreshToken() && !getPersistedClientId()) {
    logger.warn(MODULE_NAME, 'No access token, guest token, or clientId available. Cannot connect to server.');
    return;
  }
  link.start();
}

export function disconnectFromServer(): void {
  logger.info(MODULE_NAME, 'Disconnecting from server...');
  link.stop();
}

export function reconnectNow(): void {
  logger.info(MODULE_NAME, 'Manual reconnection requested');
  link.reconnectNow();
}

export function isConnected(): boolean {
  return link.connected;
}

/** Connected AND accepted by the server (what uploads need). */
export function isServerAuthenticated(): boolean {
  return link.authenticated;
}

export function getServerLink(): ServerLink {
  return link;
}

export function sendLogChunk(chunk: string, channel?: string): boolean {
  const payload = {
    clientId: getPersistedClientId(),
    chunk,
    ...(channel ? { channel } : {}), // Star Citizen channel (LIVE, PTU, ...) the chunk came from
  };
  // submit_log_chunk is never acknowledged by the server (void handler), so no ack watchdog here.
  if (!link.send('submit_log_chunk', payload)) {
    logger.warn(MODULE_NAME, 'Cannot send log chunk, not connected to server.');
    return false;
  }
  countLogUpload(chunk.length);
  return true;
}

/** An old server was told about once already. */
let oldServerSaid = false;

/**
 * Send SC game telemetry (throttled snapshot or a batch of derived events) to the server.
 * Only while the server has authenticated this client as a signed-in user. Returns true when emitted.
 * The server acks every submit_telemetry; missing acks make the link re-authenticate.
 */
export function sendTelemetry(payload: TelemetryUploadPayload, channel?: string, onRefused?: (error: string) => void): boolean {
  const count = payload.kind === 'events' ? payload.events.length : 1;
  // The server only accepts telemetry from signed-in users (guests are rejected).
  if (!getAuthStatus().isAuthenticated) {
    countDropped(count);
    return false;
  }
  if (!link.authenticated) {
    countDropped(count);
    return false;
  }
  const body = { clientId: getPersistedClientId(), ...(channel ? { channel } : {}), ...payload };
  const bytes = JSON.stringify(body).length;
  const sent = link.sendWithAck('submit_telemetry', body, (ack?: { ok?: boolean; error?: string }) => {
    if (!ack || ack.ok === false) {
      countDropped(count);
      // a server from before positions refuses every one of them: said once
      const old = payload.kind === 'position' && ack?.error === 'unknown kind';
      if (ack && !(old && oldServerSaid)) logger.warn(MODULE_NAME, `Server rejected telemetry ${payload.kind}: ${ack.error ?? 'unknown'}`);
      if (old) oldServerSaid = true;
      onRefused?.(ack?.error ?? 'no answer');
    }
  });
  if (!sent) {
    countDropped(count);
    return false;
  }
  if (payload.kind !== 'map' && payload.kind !== 'position') countTelemetryUpload(payload.kind === 'snapshot' ? 'snapshot' : 'events', bytes, payload.kind === 'events' ? payload.events.length : 0);
  return true;
}

function flushLogBuffer(): void {
  if (flushing || !link.authenticated || logChunkBuffer.length === 0) return;
  flushing = true;
  logger.info(MODULE_NAME, `Flushing ${logChunkBuffer.length} buffered log chunks...`);
  const sendNext = () => {
    if (!logChunkBuffer.length) {
      flushing = false;
      logger.info(MODULE_NAME, 'Log buffer flushed successfully.');
      return;
    }
    if (!link.authenticated) {
      flushing = false;
      logger.warn(MODULE_NAME, `Connection lost during buffer flush. ${logChunkBuffer.length} chunks kept.`);
      return;
    }
    const next = logChunkBuffer.shift()!;
    if (sendLogChunk(next.chunk, next.channel)) next.onSent?.();
    else logChunkBuffer.unshift(next); // the link dropped in between: keep it for the next flush
    setTimeout(sendNext, 50);
  };
  sendNext();
}

/** Send now when the server has authenticated this client; otherwise buffer and make sure we are (re)connecting. */
export function ensureConnectedAndSendLogChunk(chunk: string, channel?: string, hooks: UploadHooks = {}): void {
  if (link.authenticated && !flushing && logChunkBuffer.length === 0) {
    if (sendLogChunk(chunk, channel)) {
      hooks.onSent?.();
      return;
    }
  }
  // Keep order: queue behind chunks still waiting / being flushed.
  logChunkBuffer.push({ chunk, channel, ...hooks });
  if (logChunkBuffer.length > MAX_BUFFERED_CHUNKS) {
    for (const lost of logChunkBuffer.splice(0, logChunkBuffer.length - MAX_BUFFERED_CHUNKS)) lost.onDropped?.();
  }
  if (link.authenticated) flushLogBuffer();
  else connectToServer();
}

link.onServer('processed_event', (event: any) => {
  logger.info(MODULE_NAME, `Processed event received from server: ${event?.type} ${event?.id}`);
  void handleProcessedServerEvent(event);
  catchUp.live();
});

/** An org or party member shares this with us: { event, via: { type: 'org', tag } | { type: 'party' } }. */
link.onServer('shared_event', async (payload: any) => {
  try {
    const event = serverEventToClient(payload?.event, getCurrentUsername());
    if (!event) return;
    const via = payload.via?.type === 'org' && typeof payload.via.tag === 'string' ? payload.via.tag : 'party';
    event.metadata = { ...(event.metadata ?? {}), source: { server: true, local: false, external: true }, sharedVia: via };
    await processKillEvent(event, true, 0, 'server'); // silent: somebody else's contract is not our sound
  } catch (error) {
    logger.error(MODULE_NAME, 'Could not process shared event:', error);
  }
});

/**
 * The server's processed events: mostly its copy of a moment this client already read from Game.log, which
 * the event store folds into the existing row; the rest are events of other players the server shares with us.
 */
async function handleProcessedServerEvent(serverEvent: any, silent = false) {
  try {
    const clientEvent = serverEventToClient(serverEvent, getCurrentUsername());
    if (!clientEvent) {
      logger.debug(MODULE_NAME, `No feed row for server event ${serverEvent?.type} ${serverEvent?.id}`);
      return;
    }
    clientEvent.metadata = { ...(clientEvent.metadata ?? {}), source: { server: true, local: false, external: true } };
    pushDebugEvent({ source: 'server', type: String(serverEvent?.type ?? 'event'), summary: clientEvent.eventDescription || String(serverEvent?.type ?? 'server event') });
    await processKillEvent(clientEvent, silent, 0, 'server');
  } catch (error) {
    logger.error(MODULE_NAME, `Could not process server event ${serverEvent?.type} ${serverEvent?.id}:`, error);
  }
}

export { connectionEvents };
