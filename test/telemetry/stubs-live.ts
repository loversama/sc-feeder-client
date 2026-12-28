// What stands around server-connection.ts in live-connection.test.ts.
export const state = { signedIn: true, offline: false };
export const logged: string[] = [];
const keep = (...a: unknown[]) => void logged.push(a.map(String).join(' '));
// logger
export const info = keep, warn = keep, error = keep, debug = keep;
// auth-manager
export const getAuthStatus = () => (state.signedIn ? { isAuthenticated: true, userId: 'u1' } : { isAuthenticated: false });
export const getAccessToken = () => process.env.LIVE_TEST_TOKEN!;
export const getRefreshToken = () => 'r';
export const getGuestToken = () => null;
export const getPersistedClientId = () => 'test-client';
export const refreshToken = async () => true, setGuestToken = () => {}, clearGuestToken = () => {};
// server-config (read when the app's module starts, after the test has set it)
export const SERVER_URL = process.env.LIVE_TEST_URL!;
// config-manager
export const getOfflineMode = () => state.offline;
export const getOfflinePeriods = () => [];
export const getFeedCaughtUp = () => undefined, setFeedCaughtUp = () => {};
// window-manager, event-processor, log-parser, debug-bus, electron
export const getMainWindow = () => null;
export const processKillEvent = async () => {}, setSuppressRendererUpdates = () => {};
export const getCurrentUsername = () => null;
export const countLogUpload = () => {}, countTelemetryUpload = () => {}, countDropped = () => {}, pushDebugEvent = () => {};
export const app = { getVersion: () => '0.0.0' };
