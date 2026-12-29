import EventEmitter from 'events';
import { app } from 'electron';
import { performance } from 'node:perf_hooks';
import { io } from 'socket.io-client';
import WebSocket from 'ws';
import { LiveLink } from './live-link';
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
import { getFeedCaughtUp, getOfflineMode, getOfflinePeriods, setFeedCaughtUp } from './config-manager';
import { logGate } from './offline-gate';
import { offlineAt } from '../../shared/offline-periods';
import { getCurrentUsername } from './log-parser';
import { serverEventToClient } from '../../shared/feed-events';
import { SERVER_URL } from './server-config';
import { countLogUpload, countTelemetryUpload, countDropped, pushDebugEvent } from './telemetry/debug-bus';
import type { TelemetryUploadPayload } from './telemetry/telemetry-service';
import { ServerLink, makePrepareAuth, type LinkSocket, type LinkStatus } from './server-link';
import { LogPieceQueue, type PieceHooks } from './log-piece-queue';
import type { MotionLink } from './location/motion-stream';

const MODULE_NAME = 'ServerConnection';

/** Refresh the access token when it expires within this window (the server checks it at handshake). */
const TOKEN_MIN_VALIDITY_MS = 60_000;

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
  identity: () => ({ clientId: getPersistedClientId(), version: app?.getVersion?.() ?? '' }),
  allowed: () => !getOfflineMode(),
  log: (level, msg) => logger[level](MODULE_NAME, msg),
});

/** The second connection for live values (live-link.ts): only when the server names one for a signed-in user. */
const live = new LiveLink({
  open: (url, options) => new WebSocket(url, options),
  ask: () => link.ask('live_ticket', { v: 1 }, 10_000),
  now: () => performance.now(),
  random: Math.random,
  allowLocal: /^wss?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(SERVER_URL),
  version: app?.getVersion?.() ?? '',
  log: (line) => logger.info(MODULE_NAME, line),
});
const useLive = (data: unknown, fromEvent: boolean) => live.use(getAuthStatus().isAuthenticated ? data : null, fromEvent);

function sendConnectionStatus(status: LinkStatus, attempts: number, nextDelay?: number) {
  logger.info(MODULE_NAME, `Connection status update: ${status} (attempts: ${attempts}${nextDelay !== undefined ? `, nextDelay: ${nextDelay}ms` : ''})`);
  getMainWindow()?.webContents.send('connection-status-changed', status, attempts, nextDelay);
}

link.on('status', (status: LinkStatus, _prev: LinkStatus, attempt: number) => {
  // it lives only as long as the main connection is signed in
  if (status !== 'connected') live.close();
  sendConnectionStatus(status, attempt);
});
link.on('live', (data: unknown) => useLive(data, true));
link.on('reconnect-scheduled', (attempt: number, delay: number) => sendConnectionStatus('disconnected', attempt, delay));
link.on('authenticated', (data: unknown) => {
  useLive(data, false);
  connectionEvents.emit(everAuthenticated ? 'reconnected' : 'connected');
  everAuthenticated = true;
  connectionEvents.emit('authenticated');
  logPieces.pump();
  void catchUp.connected().then((n) => { if (n) logger.info(MODULE_NAME, `Feed: ${n} events from while VOIDLOG was closed or offline`); });
});
link.on('unauthenticated', () => {
  catchUp.disconnected();
  logPieces.lost();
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

/** Every log piece goes through here: lines written while offline are left out for good. */
const addLog = logGate(getOfflinePeriods, { add: (...a) => logPieces.add(...a), get waiting() { return logPieces.waiting; } });

/** A held-back connection (old logs) answers late: sending it again is safe, so this is generous. */
const PIECE_ANSWER_MS = 60_000;

const logPieces = new LogPieceQueue({
  ready: () => link.authenticated && link.connected,
  acks: () => link.logAck,
  send: (piece, onAnswer) => {
    const payload = {
      clientId: getPersistedClientId(),
      chunk: piece.chunk,
      ...(piece.channel ? { channel: piece.channel } : {}), // Star Citizen channel (LIVE, PTU, ...) the chunk came from
      ...(onAnswer ? { piece: piece.piece } : {}),
    };
    if (!onAnswer) {
      if (!link.send('submit_log_chunk', payload)) return false;
    } else {
      if (!link.authenticated || !link.connected) return false;
      void link.ask('submit_log_chunk', payload, PIECE_ANSWER_MS).then(onAnswer);
    }
    countLogUpload(piece.chunk.length);
    return true;
  },
});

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

/** An old server was told about once already. */
let oldServerSaid = false;

/**
 * Send SC game telemetry (throttled snapshot or a batch of derived events) to the server.
 * Only while the server has authenticated this client as a signed-in user. Returns true when emitted.
 * The server acks every submit_telemetry; missing acks make the link re-authenticate.
 */
export function sendTelemetry(payload: TelemetryUploadPayload, channel?: string, onRefused?: (error: string) => void): boolean {
  // offline: taken and thrown away, so nothing of it is held and sent later
  if (getOfflineMode()) return true;
  const periods = getOfflinePeriods();
  if (payload.kind === 'events') payload = { ...payload, events: payload.events.filter((e) => !offlineAt(periods, Date.parse(e.at))) };
  if (payload.kind === 'events' && !payload.events.length) return true;
  if (payload.kind === 'position' && payload.position && offlineAt(periods, Date.parse(payload.position.fixAt))) return true;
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
  // events never go the live way
  const kind = payload.kind === 'events' ? null : payload.kind;
  // a position that ends goes both ways, at once; its answer is the main connection's
  const ending = payload.kind === 'position' && !payload.position;
  if (ending) live.send('position', body);
  else if (kind) {
    const way = live.way(kind);
    // not now: nothing is dropped, the caller tries again with the newest
    if (way === 'wait' || (way === 'main' && live.held(kind))) return false;
    if (way === 'live') {
      const taken = live.send(kind, body, (error) => {
        countDropped(count);
        onRefused?.(error);
      });
      if (taken && kind === 'snapshot') countTelemetryUpload('snapshot', bytes, 0);
      return taken;
    }
  }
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

/** The live movement stream (location/motion-stream.ts): only while the server says so and we are online and signed in. */
export const motionLink: MotionLink = {
  perSecond: () => {
    if (!link.authenticated || getOfflineMode() || !getAuthStatus().isAuthenticated) return 0;
    const way = live.way('motion');
    return way === 'live' ? live.perSecond() : way === 'main' ? link.motionPerSecond : 0;
  },
  connection: () => link.stats.authenticated + live.generation,
  send({ v, n, at, position }, onRefused) {
    if (offlineAt(getOfflinePeriods(), Date.parse(position.fixAt))) return false;
    const body = { clientId: getPersistedClientId(), kind: 'motion', v, n, at, position };
    const way = live.way('motion');
    if (way !== 'main') return way === 'live' && live.send('motion', body, onRefused);
    return link.sendVolatile('submit_telemetry', body, (ack?: { ok?: boolean; error?: string }) => {
      if (ack?.ok === false) onRefused(ack.error ?? 'unknown');
    });
  },
  takes: () => {
    const on = motionLink.perSecond() > 0;
    if (live.way('now') === 'live') return on ? live.takes() : { ship: false, jump: false };
    return { ship: on && link.motionShip, jump: on && link.motionJump };
  },
  sendNow(message, onRefused) {
    if (offlineAt(getOfflinePeriods(), Date.now())) return false;
    const body = { clientId: getPersistedClientId(), kind: 'now', ...message };
    const way = live.way('now');
    if (way !== 'main') return way === 'live' && live.send('now', body, onRefused);
    return link.sendIfConnected('submit_telemetry', body, (ack?: { ok?: boolean; error?: string }) => {
      if (ack?.ok === false) onRefused(ack.error ?? 'unknown');
    });
  },
};

/** Kept until the server has it (log-piece-queue.ts); meanwhile we make sure we are (re)connecting. */
export function ensureConnectedAndSendLogChunk(chunk: string, channel?: string, hooks: PieceHooks = {}): void {
  addLog(chunk, channel, hooks);
  if (!link.authenticated) connectToServer();
}

/** Old-log pieces the server does not have yet. */
export const oldPiecesWaiting = (): number => logPieces.waitingOld;

link.onServer('processed_event', (event: any) => {
  logger.debug(MODULE_NAME, `Processed event received from server: ${event?.type} ${event?.id}`);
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
