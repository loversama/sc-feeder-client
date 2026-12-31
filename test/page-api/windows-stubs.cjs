// Stand-ins for the windows test: a made-up screen and BrowserWindow, settings kept in memory. window-places,
// page-ipc and window-reopen are the real ones.
const handlers = new Map();
const files = new Map();
const world = { windows: [], sent: [], nextId: 100, maximized: [] };
const area = { x: 0, y: 0, width: 2560, height: 1400 };
const display = { id: 1, label: 'Test', bounds: area, workArea: area, scaleFactor: 1 };

class BrowserWindow {
  constructor(o) {
    this.id = world.nextId++;
    this.box = { x: (area.width - o.width) / 2, y: (area.height - o.height) / 2, width: o.width, height: o.height };
    this.on_ = new Map();
    this.gone = false;
    this.top = false;
    this.visible = false;
    this.front = 0;
    this.sent = [];
    this.loaded = null;
    const heard = (this.heard = new Map());
    const add = (e, f) => heard.set(e, [...(heard.get(e) ?? []), f]);
    this.webContents = { id: this.id, send: (ch, x) => this.sent.push([ch, x]), isDestroyed: () => this.gone, once: add, on: add };
    world.windows.push(this);
  }
  static fromWebContents(wc) { return world.windows.find((w) => w.webContents === wc) ?? null; }
  on(e, f) { this.on_.set(e, [...(this.on_.get(e) ?? []), f]); }
  once(e, f) { this.on(e, f); }
  emit(e) { for (const f of this.on_.get(e) ?? []) f(); }
  loadFile(file, o) { this.loaded = { file, query: o?.query ?? {} }; return Promise.resolve(); }
  loadURL(url) { this.loaded = { url }; return Promise.resolve(); }
  show() { this.visible = true; }
  focus() { this.front++; }
  restore() {}
  isMinimized() { return false; }
  isVisible() { return this.visible; }
  isMaximized() { return false; }
  isFullScreen() { return false; }
  isDestroyed() { return this.gone; }
  getBounds() { return { ...this.box }; }
  getNormalBounds() { return { ...this.box }; }
  setBounds(r) { this.box = { ...this.box, ...r }; this.emit('move'); }
  setMinimumSize() {}
  setBackgroundColor() {}
  setAlwaysOnTop(on) { this.top = on; this.emit('always-on-top-changed'); }
  isAlwaysOnTop() { return this.top; }
  /** The player closes it. */
  close() { this.emit('close'); this.gone = true; for (const f of this.heard.get('destroyed') ?? []) f(); this.emit('closed'); }
}

/** The big window: nowhere on screen unless a test puts it somewhere (`main.box`). */
const main = { box: null, isDestroyed: () => false, isVisible: () => !!main.box, isMinimized: () => false, getBounds: () => ({ ...main.box }), webContents: { id: 1, sent: [], send(ch, x) { this.sent.push([ch, x]); }, isDestroyed: () => false } };

module.exports = {
  handlers, files, world, main,
  BrowserWindow,
  screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display, getDisplayMatching: () => display, on() {} },
  app: { getAppPath: () => '/app', getPath: () => '/nonexistent/voidlog-windows', isPackaged: true, on() {} },
  net: { isOnline: () => true },
  ipcMain: { handle: (c, f) => handlers.set(c, f), on() {} },
  attachTitlebarToWindow() {}, info() {}, debug() {}, warn() {}, error() {},
  getIconPath: () => null, getMainWindow: () => null, getPreloadPath: () => '', getWebContentWindow: () => main,
  getAuthStatus: () => ({ isAuthenticated: true, userId: 'me' }),
  getTelemetryService: () => null, startLocal3d() {}, getFreshAccessToken: async () => null,
  watchGame() {}, unwatchGame() {}, isGameRunning: () => false,
  createEventDetailsWindow() {}, createSettingsWindow() {}, openMapWindow() {},
};
