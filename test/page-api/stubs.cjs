// Stand-ins for Electron and the parts of the app page-ipc.ts talks to. One file for all: run.mjs points each module here.
const handlers = new Map();
const listeners = new Map();
const world = { port: Number(process.env.PAGE_API_PORT), token: '', signedIn: true, userId: 'me', log: [] };
const page = { isDestroyed: () => false, webContents: { id: 1, send() {}, isDestroyed: () => false } };
module.exports = {
  handlers, listeners, world,
  app: { getAppPath: () => '/app', getPath: () => '/nonexistent/voidlog-page-api', isPackaged: true },
  BrowserWindow: class {},
  net: { isOnline: () => true },
  isConnected: () => !!world.connected,
  ipcMain: { handle: (c, f) => handlers.set(c, f), on: (c, f) => listeners.set(c, [...(listeners.get(c) ?? []), f]) },
  attachTitlebarToWindow() {},
  info() {}, debug() {}, error() {}, warn: (_m, msg) => world.log.push(String(msg)),
  getFreshAccessToken: async () => (world.signedIn ? world.token : null),
  getLoggedInUser: () => null,
  getAuthStatus: () => ({ isAuthenticated: world.signedIn, userId: world.userId }),
  SERVER_API_URL: `http://127.0.0.1:${process.env.PAGE_API_PORT}`,
  getIconPath: () => null, getMainWindow: () => null, getPreloadPath: () => '', getWebContentWindow: () => page,
  openMainView: () => true, openOwnPlace: () => true,
  noteShowing() {}, shownIn: () => ({}), trackWindow: () => () => {}, keepPlace() {}, hasSavedPlace: () => false,
  screen: { getAllDisplays: () => [] },
  getActiveChannelName: () => 'LIVE',
  isGameRunning: () => false, unwatchGame() {}, watchGame() {},
  answerShipService: () => false, getTelemetryService: () => null, getUserCfgStatus: async () => ({ enabled: true }),
  getCurrentEventStore: () => null, getGlobalKillEvents: async () => [],
  getCurrentLocation: () => 'Unknown', local3dGear: () => ({ set: async () => ({ items: {}, bodies: {} }), file: async () => null }), startLocal3d() {},
  getFrontendSocket: () => null,
  needFrontend: (who, on) => void (world.holds ??= new Set())[on ? 'add' : 'delete'](who),
  renewFrontend: (signedIn) => void (world.renewed ??= []).push(signedIn),
  getOwnCamStatus: () => null,
  getTelemetrySettings: () => ({ figureColours: world.figureColours ?? 'voidlog' }),
};
