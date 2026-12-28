import { getOfflineMode } from './config-manager';
import EventEmitter from 'events';
import { io, Socket } from 'socket.io-client';
import * as logger from './logger';
import { getFreshAccessToken, getPersistedClientId } from './auth-manager';
import { getMainWindow } from './window-manager';
import { SERVER_URL } from './server-config';
import type { KillEvent } from '../../shared/types';

const MODULE_NAME = 'FrontendConnection';

let frontendSocket: Socket | null = null;
let isConnectedToFrontend = false;
type FrontendConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';
let currentFrontendStatus: FrontendConnectionStatus = 'disconnected';

// Heartbeat configuration
const HEARTBEAT_INTERVAL = 30000; // 30 seconds
const HEARTBEAT_TIMEOUT = 10000; // 10 seconds to wait for pong
let heartbeatInterval: NodeJS.Timeout | null = null;
let lastPongTime = Date.now();

const frontendEvents = new EventEmitter();

/** The server closed the connection itself (a sign-in it did not take): try again after this long. */
const REFUSED_RETRY_MS = 15_000;
/**
 * The server reads who connected after accepting: the socket is handed out this long after it is up. Longer than the
 * 1 s between two looks at it minus the quickest return (0.5 s), so a reconnect is always noticed.
 */
const SETTLE_MS = 700;
let readyAt = 0;
/** Who needs the connection now. */
const holds = new Set<string>();

/** Open while somebody on screen needs it, closed otherwise. */
export function needFrontend(who: string, needed: boolean): void {
  if (needed) {
    holds.add(who);
    if (!getOfflineMode()) connectToFrontend();
  } else if (holds.delete(who) && !holds.size) disconnectFromFrontend();
}

/** Another account: the old sign-in's connection is dropped; signed out nothing opens again. */
export function renewFrontend(signedIn: boolean): void {
  disconnectFromFrontend();
  if (!signedIn) holds.clear();
  else if (holds.size && !getOfflineMode()) connectToFrontend();
}

// Heartbeat functions
function startHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
  }
  
  lastPongTime = Date.now();
  
  heartbeatInterval = setInterval(() => {
    if (!frontendSocket || !frontendSocket.connected) {
      stopHeartbeat();
      return;
    }
    
    // Check if we've received a pong recently
    const timeSinceLastPong = Date.now() - lastPongTime;
    if (timeSinceLastPong > HEARTBEAT_INTERVAL + HEARTBEAT_TIMEOUT) {
      logger.warn(MODULE_NAME, `No pong received for ${timeSinceLastPong}ms, connection may be unhealthy`);
      // Trigger reconnection
      frontendSocket.disconnect();
      frontendSocket.connect();
      return;
    }
    
    // Send ping
    frontendSocket.emit('ping', {
      timestamp: Date.now(),
      clientId: getPersistedClientId(),
    });
    
    logger.debug(MODULE_NAME, 'Heartbeat ping sent');
  }, HEARTBEAT_INTERVAL);
}

function stopHeartbeat() {
  if (heartbeatInterval) {
    clearInterval(heartbeatInterval);
    heartbeatInterval = null;
  }
}

// Helper function to send frontend connection status updates to renderer
function sendFrontendConnectionStatus(status: FrontendConnectionStatus) {
  if (status !== currentFrontendStatus) {
    logger.info(MODULE_NAME, `Frontend connection status changed: ${currentFrontendStatus} -> ${status}`);
    currentFrontendStatus = status;
    getMainWindow()?.webContents.send('frontend-connection-status-changed', status);
  }
}

/**
 * Connects to the /frontend WebSocket namespace for receiving role-filtered events.
 * Server determines what events this client should receive based on authentication.
 * Client has no role awareness - just receives what server sends.
 * Opened only while something on screen needs it; the sign-in is read again for every (re)connection.
 */
export function connectToFrontend(): Socket {
  if (frontendSocket) return frontendSocket;

  // Assume production by default, only use development path if explicitly set
  const socketPath = process.env.NODE_ENV === 'development' ? '/socket.io/' : '/production/socket.io/';
  logger.info(MODULE_NAME, `Connecting to frontend namespace at ${SERVER_URL}/frontend`);
  sendFrontendConnectionStatus('connecting');

  frontendSocket = io(`${SERVER_URL}/frontend`, {
    // Add production path prefix if server is in production mode
    path: socketPath,
    reconnection: true,
    reconnectionAttempts: Infinity, // Keep trying indefinitely
    reconnectionDelay: 1000, // Start with 1 second delay
    reconnectionDelayMax: 10000, // Somebody is looking: back soon after the server is
    timeout: 30000, // 30 second connection timeout
    transports: ['websocket'],
    auth: (send) => {
      // only: 'wall' = send this socket none of the event feed and statistics (older servers ignore it)
      const base = { clientId: getPersistedClientId(), only: 'wall' };
      void getFreshAccessToken().then(
        (token) => send({ ...base, ...(token ? { token } : {}) }),
        () => send(base),
      );
    },
    forceNew: true,
  });
  const socket = frontendSocket;
  socket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') setTimeout(() => frontendSocket === socket && socket.connect(), REFUSED_RETRY_MS);
  });

  frontendSocket.on('connect', () => {
    logger.success(MODULE_NAME, '🟢 ═══════════════════════════════════════════════════════════════');
    logger.success(MODULE_NAME, '🟢 ✅ FRONTEND WEBSOCKET CONNECTED SUCCESSFULLY!');
    logger.success(MODULE_NAME, `🟢 Socket ID: ${frontendSocket?.id}`);
    logger.success(MODULE_NAME, `🟢 Connected to: ${SERVER_URL}/frontend`);
    logger.success(MODULE_NAME, '🟢 ═══════════════════════════════════════════════════════════════');
    isConnectedToFrontend = true;
    readyAt = Date.now() + SETTLE_MS;
    sendFrontendConnectionStatus('connected');
    startHeartbeat(); // Start heartbeat when connected
    frontendEvents.emit('connected');
  });

  frontendSocket.on('disconnect', (reason) => {
    logger.warn(MODULE_NAME, `Disconnected from frontend namespace: ${reason}`);
    isConnectedToFrontend = false;
    stopHeartbeat(); // Stop heartbeat when disconnected
    sendFrontendConnectionStatus('disconnected');
    frontendEvents.emit('disconnected', reason);
  });

  frontendSocket.on('connect_error', (error) => {
    logger.error(MODULE_NAME, '🔴 ═══════════════════════════════════════════════════════════════');
    logger.error(MODULE_NAME, '🔴 ❌ FRONTEND WEBSOCKET CONNECTION FAILED!');
    logger.error(MODULE_NAME, `🔴 Error: ${error.message}`);
    logger.error(MODULE_NAME, `🔴 Error Details: ${JSON.stringify(error)}`);
    logger.error(MODULE_NAME, `🔴 Server URL: ${SERVER_URL}/frontend`);
    logger.error(MODULE_NAME, '🔴 ═══════════════════════════════════════════════════════════════');
    sendFrontendConnectionStatus('error');
    // Not passed on as an 'error' event: with nobody listening that throws, and the reconnecting stops with it.
  });

  // Note: Event reception is handled by /client namespace
  // /frontend is used for admin features, stats, and dashboard updates only

  // Listen for global stats updates
  frontendSocket.on('globalStatsUpdate', (stats: any) => {
    logger.debug(MODULE_NAME, 'Received global stats update');
    getMainWindow()?.webContents.send('global-stats-update', stats);
  });

  // Listen for dashboard stats updates
  frontendSocket.on('dashboardStatsUpdate', (stats: any) => {
    logger.debug(MODULE_NAME, 'Received dashboard stats update');
    getMainWindow()?.webContents.send('dashboard-stats-update', stats);
  });

  // Handle pong responses for heartbeat
  frontendSocket.on('pong', (data: any) => {
    lastPongTime = Date.now();
    const roundTripTime = data.received ? lastPongTime - data.received : 0;
    logger.debug(MODULE_NAME, `Heartbeat pong received (RTT: ${roundTripTime}ms)`);
  });
  return socket;
}

/**
 * Disconnects from the frontend namespace
 */
export function disconnectFromFrontend(): void {
  if (frontendSocket) {
    logger.info(MODULE_NAME, 'Disconnecting from frontend namespace...');
    stopHeartbeat(); // Stop heartbeat before disconnecting
    frontendSocket.disconnect();
    frontendSocket = null;
    isConnectedToFrontend = false;
    sendFrontendConnectionStatus('disconnected');
  }
}

/**
 * Checks if connected to frontend namespace
 */
export function isFrontendConnected(): boolean {
  return frontendSocket?.connected ?? false;
}

/**
 * Gets the current frontend connection status
 */
export function getFrontendConnectionStatus(): FrontendConnectionStatus {
  return currentFrontendStatus;
}

/** The /frontend socket while it is connected (the Telemetry page's body-cam live view uses it). Read-only use. */
export function getFrontendSocket(): Socket | null {
  return frontendSocket?.connected && Date.now() >= readyAt ? frontendSocket : null;
}

export { frontendEvents };
