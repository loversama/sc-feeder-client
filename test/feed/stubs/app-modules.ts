// Electron / network bound modules around the feed path. What they receive is recorded in `seen`.
export const seen = {
  renderer: [] as any[],
  notifications: [] as string[],
  csv: [] as any[],
  errors: [] as string[],
  /** What would reach the log file besides errors. */
  logged: [] as string[],
  serverHandlers: new Map<string, (payload: any) => void>(),
};
// window-manager
export const getMainWindow = () => ({ webContents: { send: (channel: string, data: any) => { if (channel === 'kill-feed-event' && data) seen.renderer.push(structuredClone(data)); } } });
// notification-manager, csv-logger
export const showNotification = (title: string) => { seen.notifications.push(title); };
export const logKillToCsv = async (e: any) => { seen.csv.push(e); };
// logger
const text = (a: any[]) => a.map((x) => (x instanceof Error ? x.message : typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
export const error = (m: string, ...a: any[]) => { seen.errors.push(`[${m}] ${text(a)}`); };
export const info = (m: string, ...a: any[]) => { seen.logged.push(`[${m}] ${text(a)}`); };
export const warn = info, debug = () => {}, success = () => {}, startup = () => {}, path = () => {}, database = () => {};
// config-manager
export const store: any = { get: () => undefined, set: () => {} };
export const getLastLoggedInUser = () => null;
export const setLastLoggedInUser = () => {};
export const getFetchProfileData = () => false;
export const getFeedMode = () => 'global';
export const getOfflineMode = () => false, getOfflinePeriods = () => [];
export const addDiscoveredCategory = () => {};
// rsi-scraper (a lookup takes a moment, like the real one)
export const defaultProfileData: any = {};
export const fetchRsiProfileData = async () => { await new Promise((r) => setTimeout(r, 5)); return {}; };
// definitionsService
export const resolveEntityName = (name: string) => ({ category: name.includes('_PU_AI_') ? 'npc' : 'ship', displayName: name.replace(/^[A-Z]{4}_/, '').replace(/_/g, ' ') });
export const getEntityName = (name: string) => name;
export const isNpcEntity = (name: string) => name.includes('_PU_AI_');
// session-manager, auth-manager, app-lifecycle, server-config, debug-bus
export const startNewSession = () => {};
export const getAuthStatus = () => ({ isAuthenticated: true });
export const getAccessToken = () => 't', getGuestToken = () => null, getRefreshToken = () => null, getPersistedClientId = () => 'c';
export const refreshToken = async () => true, setGuestToken = () => {}, clearGuestToken = () => {};
export const getDetailedUserAgent = () => 'test';
export const SERVER_URL = 'http://localhost';
export const countLogUpload = () => {}, countTelemetryUpload = () => {}, countDropped = () => {}, pushDebugEvent = () => {};
// server-link: keeps the handlers the client registers, so a test can play the server
export const makePrepareAuth = () => async () => ({});
export class ServerLink {
  connected = true; authenticated = true;
  on() {} start() {} stop() {} reconnectNow() {} send() { return true; } sendWithAck() { return true; }
  onServer(event: string, cb: (payload: any) => void) { seen.serverHandlers.set(event, cb); }
}
// csv-logger / zone managers stay out of the way (the parser falls back to its simple location tracking)
export class ZoneHistoryManager { constructor() { throw new Error('stub'); } }
export const ZoneResolver: any = { initialize() {} };
export const ZoneClassifier: any = {};
export const getFeedCaughtUp = () => undefined, setFeedCaughtUp = () => {};
export const getTelemetrySettings = () => ({ missionGoals: true });
