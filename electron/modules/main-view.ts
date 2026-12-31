/**
 * The content area of the main window: which section is open, and the one WebContentsView that holds
 * voidlog.gg. Single owner of both; every other navigation path (feed icons, tray, search) ends here.
 *
 * The view is kept alive behind Telemetry and search, so going back to the website is instant. Moving
 * between website sections uses the site's own router: the old page stays until the new one is there.
 */
import { getOfflineMode } from './config-manager';
import { app, BrowserWindow, ipcMain, net, session, WebContentsView } from 'electron';
import { stationAnswer, stationDir } from './station-files';
import { keepGround } from './theme-ground';
import * as logger from './logger';
import { getAuthStatus, getCurrentAuthTokens, getFreshAccessToken, getRefreshToken, clearWebSignIn } from './auth-manager';
import { ownerOf } from './login-keeper';
import { answerRenewal, withLogin, type SiteLoginDeps } from './site-login';
import { getLastLoggedInUser, store } from './config-manager';
import { isSite, limitPermissions, pageMayHaveSignIn, senderMayHaveSignIn, signInAllowedFor, siteUrl } from './site-guard';
import { noteShowing, shownIn } from './window-places';
import { clearSearchDrop, hideSearchDrop, layoutSearchDrop, registerSearchDropIpc } from './search-drop';
import { BACKGROUND_CSS, tellBackgroundNow, watchBackground } from './site-background';
import { createWebContentWindow, getPreloadPath, getWebContentWindow } from './window-manager';
import { isMainSection, isWebSection, problemFromError, problemFromStatus, retryDelay, safeSitePath, sectionOfUrl, placePath, sectionPath, STALE_PAGE_MS, type MainSection, type MainViewState, type WebProblem, type WebSection } from '../../shared/main-view';

const MODULE_NAME = 'MainView';
const SLOW_MS = 8000;
const TIMEOUT_MS = 35_000;
const PARTITION = 'persist:attached-webcontent';

let win: BrowserWindow | null = null;
let view: WebContentsView | null = null;
let sessionReady = false;
let state: MainViewState = { section: 'profile', opened: 0, web: { phase: 'idle', problem: null, busy: false } };
/** Distance from the top of the window to the content area, as the window reports it. */
let top = 56;
/** Where the header bar itself ends: `top` also counts the notices under it, and the dropdown covers those. */
let barBottom = 56;
/** The page to show, kept so Retry goes where the player was heading. */
let targetPath: string | null = null;
/**
 * A place from this player's own telemetry, shown on the website's map. Where they are stays on this PC: the
 * map is loaded without it and then told inside the page, so it is in no request, and it is not saved.
 */
let ownPlace: string | null = null;
const bare = (path: string) => (path === ownPlace ? path.split('?')[0] : path);
let attempts = 0;
let loadSeq = 0;
/** The navigation in the view ended in an error page: its dom-ready must not show it. */
let navFailed = false;
/** When the page in the view was last loaded in full. */
let loadedAt = 0;
const timers: { slow?: NodeJS.Timeout; dead?: NodeJS.Timeout; retry?: NodeJS.Timeout } = {};

export const getMainViewState = (): MainViewState => state;

/**
 * Other views of the website (the Map pop-out window). They share this view's session, so the same sign-in
 * rules hold for them: the same cookies, the same renewal answer, the same sign-in updates, cleared together.
 */
const extraViews = new Set<Electron.WebContents>();
export function addSiteView(wc: Electron.WebContents): void {
  extraViews.add(wc);
  wc.once('destroyed', () => extraViews.delete(wc));
}
/** webPreferences for another view of the website (the session is prepared first). */
export function siteViewPreferences(): Electron.WebPreferences {
  prepareSession();
  return {
    nodeIntegration: false,
    contextIsolation: true,
    webSecurity: true,
    allowRunningInsecureContent: false,
    session: session.fromPartition(PARTITION),
    devTools: !app.isPackaged,
    preload: getPreloadPath('webcontents-view-preload.mjs'),
  };
}
/** The address to load a website page at in the app, with the sign-in cookies set first. */
export async function siteAddress(path: string): Promise<string> {
  await setCookies();
  return `${siteUrl()}${path}${path.includes('?') ? '&' : '?'}source=electron&embedded=true${getCurrentAuthTokens()?.accessToken ? '&auth=true' : ''}`;
}
/** The website page the main window shows or is heading to, without the player's own place. */
export const mainViewPath = (): string | null => (targetPath ? bare(targetPath) : null);
/** The website's WebContents while it exists (auth updates). */
export const getSiteContents = () => (view && !view.webContents.isDestroyed() ? view.webContents : null);

/** The website's top frame; its `url` is the page that is really there, not one still loading. */
export const siteFrame = () => getSiteContents()?.mainFrame ?? null;
/** The player is looking at the Map section. */
export const mapOnScreen = () => !!win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && state.section === 'map' && state.web.phase === 'ready';

const username = () => getCurrentAuthTokens()?.user?.username ?? (getLastLoggedInUser() || null);

function setState(patch: { section?: MainSection; opened?: number; back?: boolean; web?: Partial<MainViewState['web']> }): void {
  const before = state.section;
  state = { opened: patch.opened ?? state.opened, section: patch.section ?? state.section, back: patch.back ?? state.back, web: { ...state.web, ...patch.web } };
  layout();
  if (win && !win.isDestroyed()) win.webContents.send('main-view:state', state);
  if (before !== state.section) broadcastStatus();
  // The news is not a place to come back to.
  if (win && state.section !== 'whats-new') noteShowing('main', { ...shownIn('main'), section: state.section, path: isWebSection(state.section) ? bare(targetPath ?? '') : '' });
}

/** The feed window lights the icon of the open section. */
function broadcastStatus(): void {
  const status = { isOpen: !!win, activeSection: win ? state.section : null, architecture: 'webcontentsview' };
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('web-content-window-status', status);
}

function layout(): void {
  if (!win || win.isDestroyed() || !view) return;
  const { width, height } = win.getContentBounds();
  view.setBounds({ x: 0, y: top, width, height: Math.max(0, height - top) });
  view.setVisible(isWebSection(state.section) && state.web.phase === 'ready');
  layoutSearchDrop();
}

// --- loading ------------------------------------------------------------------------------------

function clearTimers(): void {
  for (const k of ['slow', 'dead', 'retry'] as const) {
    clearTimeout(timers[k]);
    delete timers[k];
  }
}

function fail(problem: WebProblem): void {
  clearTimers();
  loadSeq++;
  navFailed = true;
  setState({ web: { phase: 'error', problem, busy: false } });
  // Quietly try again while someone is looking at it; Retry and coming back online do it at once.
  timers.retry = setTimeout(() => isWebSection(state.section) && state.web.phase === 'error' && load(true), retryDelay(attempts++));
}

/**
 * Full load of the target page. The window shows a skeleton until the page has painted; a `quiet` load
 * leaves what is there (the error message, or the old page) marked busy instead.
 */
function load(quiet = false): void {
  if (!win || win.isDestroyed()) return;
  clearTimers();
  let v: WebContentsView;
  try {
    v = ensureView(win);
  } catch (err) {
    logger.error(MODULE_NAME, 'The website view could not be created:', err);
    return fail('internal');
  }
  const seq = ++loadSeq;
  navFailed = false;
  setState({ web: quiet ? { busy: true } : { phase: 'loading', problem: null, busy: false } });
  timers.slow = setTimeout(() => seq === loadSeq && state.web.phase === 'loading' && setState({ web: { phase: 'slow' } }), SLOW_MS);
  timers.dead = setTimeout(() => {
    if (seq !== loadSeq) return;
    v.webContents.stop();
    fail(net.isOnline() ? 'timeout' : 'offline');
  }, TIMEOUT_MS);
  const wanted = targetPath ?? sectionPath('profile', username());
  const path = bare(wanted);
  const url = `${siteUrl()}${path}${path.includes('?') ? '&' : '?'}source=electron&embedded=true${getCurrentAuthTokens()?.accessToken ? '&auth=true' : ''}`;
  void setCookies().then(() => {
    // Failures arrive as did-fail-load / did-navigate; the promise rejection says nothing more.
    if (seq !== loadSeq || v.webContents.isDestroyed()) return;
    if (path !== wanted) v.webContents.once('dom-ready', () => void tellPlace(wanted));
    v.webContents.loadURL(url).catch(() => {});
  });
}

/** Move inside the site with its own router. False when the site is not up or refuses. */
async function routeTo(path: string): Promise<boolean> {
  const wc = getSiteContents();
  if (!wc || state.web.phase !== 'ready') return false;
  if (!net.isOnline()) return false;
  const seq = ++loadSeq;
  setState({ web: { busy: true } });
  const js = `(async () => {
    const r = document.querySelector('#__nuxt')?.__vue_app__?.config?.globalProperties?.$router;
    // A page the site's router does not know is loaded in full, so that its answer is seen.
    if (!r || !r.resolve(${JSON.stringify(path)}).matched.length) return false;
    const bad = await r.push(${JSON.stringify(path)});
    return !bad || location.pathname === ${JSON.stringify(path.split('?')[0])};
  })()`;
  const ok = await Promise.race([wc.executeJavaScript(js).catch(() => false), new Promise<false>((r) => setTimeout(() => r(false), SLOW_MS))]);
  if (seq !== loadSeq) return true; // a newer click took over
  setState({ web: { busy: false } });
  return ok === true;
}

/** The map is up: go to the player's own place with the site's router, once that has started. */
async function tellPlace(path: string): Promise<void> {
  for (let i = 0; i < 40 && ownPlace === path; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const cur = getSiteContents()?.getURL();
    // Moved on meanwhile.
    if (!cur || !samePage(cur, bare(path)) || state.section !== 'map') return;
    if (state.web.phase === 'ready' && (await routeTo(path))) return;
  }
}

/** Same page, query included: `/map?location=x` is another place on the map than `/map`. Ours is not counted. */
function samePage(url: string, path: string): boolean {
  const a = new URL(url);
  const b = new URL(path, a.origin);
  for (const k of ['source', 'embedded', 'auth']) a.searchParams.delete(k);
  return a.pathname === b.pathname && a.search === b.search;
}

async function show(path: string): Promise<void> {
  targetPath = path;
  const cur = getSiteContents()?.getURL();
  if (cur && state.web.phase === 'ready' && Date.now() - loadedAt > STALE_PAGE_MS) return load(true);
  if (cur && state.web.phase === 'ready' && samePage(cur, path)) return;
  if (state.web.phase === 'ready' && (await routeTo(path))) return;
  if (targetPath === path) load();
}

// --- the view ------------------------------------------------------------------------------------

function ensureView(w: BrowserWindow): WebContentsView {
  if (view && !view.webContents.isDestroyed()) return view;
  prepareSession();
  const v = new WebContentsView({
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      session: session.fromPartition(PARTITION),
      devTools: !app.isPackaged,
      preload: getPreloadPath('webcontents-view-preload.mjs'),
    },
  });
  view = v;
  v.setBackgroundColor('#0b0b0e');
  keepGround(v, '#0b0b0e');
  v.setVisible(false);
  w.contentView.addChildView(v);
  const wc = v.webContents;
  // A click on the page closes the search dropdown over it.
  wc.on('before-mouse-event', (_e, mouse) => mouse.type === 'mouseDown' && hideSearchDrop());

  // Ctrl+K is the window's search also while the website has the keyboard.
  wc.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt || input.shift || input.key.toLowerCase() !== 'k') return;
    if (!win || win.isDestroyed()) return;
    e.preventDefault();
    win.webContents.focus();
    win.webContents.send('main-view:find');
  });
  wc.on('did-navigate', (_e, url, status) => {
    if (!isSite(url)) return;
    const problem = problemFromStatus(status, url);
    if (problem) return fail(problem);
    noteUrl(url);
    void setCookies();
  });
  wc.on('did-navigate-in-page', (_e, url, isMain) => isMain && noteUrl(url));
  wc.on('dom-ready', async () => {
    const seq = loadSeq;
    await wc.insertCSS(SITE_CSS + BACKGROUND_CSS).catch(() => {});
    tellBackgroundNow(win);
    sendAuth();
    if (seq !== loadSeq || navFailed || !isSite(wc.getURL())) return;
    clearTimers();
    attempts = 0;
    loadedAt = Date.now();
    setState({ web: { phase: 'ready', problem: null, busy: false } });
  });
  wc.on('did-fail-load', (_e, code, desc, _url, isMain) => {
    if (!isMain) return;
    const problem = problemFromError(code, net.isOnline());
    if (!problem) return;
    logger.warn(MODULE_NAME, `Website did not load: ${desc} (${code})`);
    fail(problem);
  });
  wc.on('render-process-gone', (_e, d) => {
    if (d.reason === 'clean-exit') return;
    logger.warn(MODULE_NAME, `Website process ended: ${d.reason}`);
    fail('server');
  });
  return v;
}

/** The site moved by itself (a link in the page): light the right tab. */
function noteUrl(url: string): void {
  if (!isSite(url)) return;
  const u = new URL(url);
  for (const k of ['source', 'embedded', 'auth']) u.searchParams.delete(k);
  targetPath = u.pathname + u.search;
  const s = sectionOfUrl(url);
  if (s && isWebSection(state.section) && s !== state.section) setState({ section: s });
}

/**
 * The window has its own navigation bar: hide the site's, and the spacer under it. The spacer goes by its own
 * class; `.h-16` only right after the header, or any tall-enough first block of a page would be hidden too.
 */
// The footer is for the browser, not the app. A scroller the site styles itself keeps its own bar.
export const SITE_CSS = `
  .modern-navbar, .nav-spacer, .modern-navbar + .h-16 { display: none !important; }
  /* with no header, the site leaves no room for one (sticky tops, a page at least as high as the window) */
  :root { --vl-header-h: 0px !important; }
  .sticky-header-container { top: -1px !important; }
  .vl-foot, .copyright-notice-section { display: none !important; }
  ::-webkit-scrollbar { width: 10px !important; height: 10px !important; }
  ::-webkit-scrollbar, ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-track { border-radius: 0 !important; }
  ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent !important; }
  ::-webkit-scrollbar-thumb { background: rgba(255, 255, 255, 0.22) !important; }
`;

function prepareSession(): void {
  if (sessionReady) return;
  sessionReady = true;
  const ses = session.fromPartition(PARTITION);
  limitPermissions(ses);

  // Development only: stations built on this PC stand in for the server's body files.
  const stations = stationDir(app.isPackaged, process.env);
  if (stations) {
    // The map lists the files on the website and fetches them from the API host, so both are answered.
    const handle = (request: Request) => {
      const own = stationAnswer(stations, new URL(request.url).pathname);
      if (!own) return net.fetch(request, { bypassCustomProtocolHandlers: true });
      return new Response(new Uint8Array(own.body), { headers: { 'content-type': own.type, 'access-control-allow-origin': new URL(siteUrl()).origin } });
    };
    ses.protocol.handle('http', handle);
    ses.protocol.handle('https', handle);
  }
  ses.webRequest.onBeforeSendHeaders((d, cb) => {
    // The address may name the player's own place: no request says which page it came from in detail.
    for (const k of Object.keys(d.requestHeaders)) if (k.toLowerCase() === 'referer') d.requestHeaders[k] = d.requestHeaders[k].split('?')[0];
    if (!signInAllowedFor(d.url)) return cb({ requestHeaders: d.requestHeaders });
    withLogin(d.url, d.requestHeaders, siteLogin).then(
      (requestHeaders) => cb({ requestHeaders }),
      () => cb({ requestHeaders: d.requestHeaders }),
    );
  });
}

/** The app's login, as the website view may use it (site-login.ts). */
const siteLogin: SiteLoginDeps = {
  user: () => (getRefreshToken() && !getOfflineMode() ? (getAuthStatus().userId ?? null) : null),
  refreshToken: getRefreshToken,
  fresh: () => getFreshAccessToken(5000),
};
const siteRefreshCookies = async () => {
  const all = await session.fromPartition(PARTITION).cookies.get({ name: 'refresh_token' });
  const site = new URL(siteUrl()).hostname;
  return all.filter((c) => (c.domain ?? '').replace(/^\./, '') === site);
};

/** Versions up to 0.3.13 gave the website the app's own refresh token. Take it back, or the website would spend it. */
async function dropOurRefreshCookie(): Promise<void> {
  const me = siteLogin.user();
  if (!me) return;
  let dropped = 0;
  for (const c of await siteRefreshCookies()) {
    if (ownerOf(c.value) !== me) continue;
    await session.fromPartition(PARTITION).cookies.remove(`${c.secure ? 'https' : 'http'}://${c.domain?.replace(/^\./, '')}${c.path ?? '/'}`, c.name).then(() => dropped++, () => {});
  }
  if (dropped) logger.info(MODULE_NAME, `Removed ${dropped} old sign-in cookie(s) from the website view`);
}

/** Offline: the website views hold no sign-in. Every page load waits for this. */
let webCleared: Promise<void> = Promise.resolve();
const clearSite = () => (webCleared = clearWebSignIn().catch((err) => logger.warn(MODULE_NAME, `Could not sign the website view out: ${err}`)));

/** The offline switch was moved: open website pages are signed out, or signed in again, and load afresh. */
export async function siteOfflineChanged(): Promise<void> {
  const views = () => [getSiteContents(), ...extraViews].filter((wc): wc is Electron.WebContents => !!wc && !wc.isDestroyed());
  if (getOfflineMode()) {
    await clearSite();
    for (const wc of views()) wc.send('auth-data-updated', { accessToken: null, refreshToken: null, user: null, isAuthenticated: false });
  } else {
    await setCookies();
  }
  for (const wc of views()) wc.reload();
}

async function setCookies(): Promise<void> {
  await webCleared;
  // First, and also with no access token yet: an old cookie must be gone before the site's first request.
  await dropOurRefreshCookie().catch(() => {});
  const t = getCurrentAuthTokens();
  if (!t?.accessToken || getOfflineMode()) return;
  const { origin, protocol } = new URL(siteUrl());
  const jar = session.fromPartition(PARTITION).cookies;
  const put = (name: string, value: string, seconds: number) => jar.set({ url: origin, name, value, expirationDate: Date.now() / 1000 + seconds, httpOnly: false, secure: protocol === 'https:' });
  try {
    await put('access_token', t.accessToken, 15 * 60);
    if (t.user) await put('user_data', JSON.stringify(t.user), 24 * 3600);
  } catch (err) {
    logger.warn(MODULE_NAME, `Could not hand the sign-in to the website view: ${err}`);
  }
}

function sendAuth(): void {
  const t = getCurrentAuthTokens();
  if (!t) return;
  for (const wc of [getSiteContents(), ...extraViews]) if (wc && pageMayHaveSignIn(wc)) sendAuthTo(wc);
}
export function sendAuthTo(wc: Electron.WebContents): void {
  const t = getCurrentAuthTokens();
  if (t && !getOfflineMode() && !wc.isDestroyed() && pageMayHaveSignIn(wc)) wc.send('auth-data-updated', { accessToken: t.accessToken, refreshToken: null, user: t.user, isAuthenticated: !!t.accessToken });
}

// --- sign-in -------------------------------------------------------------------------------------

/**
 * Whose pages and site data (cookies, saved filters) the view holds; '' = signed out, undefined = not known.
 * Kept between runs: at start the sign-in arrives a little later, and the same player again is no change.
 */
let shownFor: string | undefined;
function setShownFor(who: string): void {
  shownFor = who;
  if (store.get('siteOwner') !== who) store.set('siteOwner', who);
}

/** The player signed in on the website itself: its page and data are already the new account's. */
export function noteSiteSignIn(): void {
  const who = getAuthStatus().userId ?? '';
  if (shownFor === who) return;
  setShownFor(who);
  // The rest of the app (people lists, tray) learns of it the usual way.
  ipcMain.emit('auth-status-changed-internal');
}

/** Signed in, out, or switched account: nothing of the previous account may stay on screen or on disk. */
async function onSignInChange(): Promise<void> {
  const who = getAuthStatus().userId ?? '';
  if (shownFor === undefined || shownFor === who) {
    setShownFor(who);
    // Same player, new token: pass it on quietly.
    if ((view || extraViews.size) && who) void setCookies().then(sendAuth);
    return;
  }
  const before = shownFor;
  setShownFor(who);
  clearTimers();
  loadSeq++;
  targetPath = null;
  attempts = 0;
  if (view && !view.webContents.isDestroyed()) {
    win?.contentView.removeChildView(view);
    view.webContents.close();
  }
  view = null;
  if (!who && state.section === 'profile-settings') setState({ section: 'profile' });
  setState({ web: { phase: 'idle', problem: null, busy: false } });
  // Signing in from signed out: there is nothing of another account, so saved filters and language stay.
  if (before) await session.fromPartition(PARTITION).clearStorageData({ storages: ['cookies', 'localstorage'] }).catch((err) => logger.warn(MODULE_NAME, `Could not clear the website data: ${err}`));
  // The other views showed the previous account's pages: load them again for this one (or signed out).
  if (extraViews.size) await setCookies().catch(() => {});
  for (const wc of extraViews) if (!wc.isDestroyed() && shownFor === who) wc.reload();
  if (win && isWebSection(state.section) && shownFor === who) void show(sectionPath(state.section, username()));
}

// --- window --------------------------------------------------------------------------------------

function attach(w: BrowserWindow): void {
  if (win === w) return;
  win = w;
  // Behind the game or not focused: the page's animations pause (site-background.ts).
  watchBackground(w, getSiteContents);
  w.on('resize', layout);
  for (const e of ['show', 'restore'] as const) w.on(e as 'show', tellShown);
  w.once('closed', () => {
    if (win !== w) return;
    clearTimers();
    loadSeq++;
    if (view && !view.webContents.isDestroyed()) view.webContents.close();
    view = null;
    win = null;
    attempts = 0;
    state = { ...state, web: { phase: 'idle', problem: null, busy: false } };
    broadcastStatus();
  });
}

/** Open a section in the main window, creating or focusing the window. */
export function openMainView(section: MainSection, opts: { path?: string; /** the page of last time, not one just asked for */ restored?: boolean } = {}): boolean {
  askedFor = opts.path !== undefined && !opts.restored;
  let w = getWebContentWindow();
  if (!w || w.isDestroyed()) w = createWebContentWindow(section);
  if (!w) return false;
  attach(w);
  if (w.isMinimized()) w.restore();
  if (w.isVisible()) w.focus();
  goTo(section, opts.path);
  return true;
}

// --- the news (whats-new.ts) ---------------------------------------------------------------------

/** The player opened one page in particular (a place, a piece of gear): nothing may come in front of it. */
let askedFor = false;
let beforeNews: MainSection = 'telemetry';
const shownListeners: Array<() => void> = [];
/** The big window came into view: opened, shown again or restored. */
export const onMainShown = (fn: () => void): void => void shownListeners.push(fn);
const tellShown = () => shownListeners.forEach((fn) => fn());
/** Changes with every page opened; null while the window is out of view or shows a page just asked for. */
export const mainOpened = (): number | null => (win && !win.isDestroyed() && win.isVisible() && !win.isMinimized() && !askedFor && state.section !== 'whats-new' ? state.opened : null);

/** Puts the news in the content area. The window is not opened, raised or focused. */
export function showNews(): boolean {
  if (mainOpened() === null) return false;
  goTo('whats-new');
  return true;
}
/** Back to what was there before. */
export function leaveNews(): boolean {
  if (state.section !== 'whats-new') return false;
  goTo(beforeNews, isWebSection(beforeNews) ? (targetPath ?? undefined) : undefined);
  return true;
}

/** Show a place from the player's own telemetry on the map. */
export function openOwnPlace(link: string): boolean {
  ownPlace = link;
  return openMainView('map', { path: link });
}

/** A link on the Map pop-out: the page opens in the main window, brought to the front, and the map stays. */
export function openFromMap(path: string): boolean {
  if (!openMainView(sectionOfUrl(path) ?? (isWebSection(state.section) ? state.section : 'profile'), { path })) return false;
  const w = getWebContentWindow();
  if (w && !w.isDestroyed() && !w.isVisible()) w.show();
  return true;
}

/** The page of a piece of gear, from the telemetry page or its own window. The bar then has a way back. */
let gearPage: string | null = null;
export function openFromTelemetry(path: string): boolean {
  if (!openMainView(isWebSection(state.section) ? state.section : 'profile', { path })) return false;
  gearPage = path;
  setState({ back: true });
  const w = getWebContentWindow();
  if (w && !w.isDestroyed() && !w.isVisible()) w.show();
  return true;
}

function goTo(section: MainSection, path?: string): void {
  clearSearchDrop();
  if (section === 'whats-new' && state.section !== 'whats-new') beforeNews = state.section;
  setState({ section, opened: state.opened + 1, back: false });
  broadcastStatus();
  if (isWebSection(section)) void show(path ?? sectionPath(section as WebSection, username()));
}

export function registerMainViewIpc(): void {
  // The sign-in is not read yet when this runs: never take "nobody" from it.
  shownFor = store.get('siteOwner');
  if (getOfflineMode()) void clearSite(); // before the first page: a sign-in the site kept must not be used
  ipcMain.on('auth-status-changed-internal', () => void onSignInChange());
  const fromWindow = (e: { sender: Electron.WebContents }) => {
    const w = getWebContentWindow();
    return !!w && !w.isDestroyed() && e.sender.id === w.webContents.id;
  };
  /** The window's page is up (first load or reload). */
  ipcMain.handle('main-view:ready', (e, headerHeight: unknown) => {
    if (!fromWindow(e)) return null;
    if (typeof headerHeight === 'number' && headerHeight >= 0 && headerHeight < 400) top = Math.round(headerHeight);
    const w = getWebContentWindow()!;
    const fresh = win !== w;
    attach(w);
    // a window made for a gear page: its first load must be that page, not the section's own
    if (fresh && state.back && gearPage) openFromTelemetry(gearPage);
    else if (fresh || (isWebSection(state.section) && state.web.phase === 'idle')) goTo(state.section);
    else layout();
    if (fresh) tellShown();
    return state;
  });
  ipcMain.on('main-view:header', (e, h: unknown, bar: unknown) => {
    if (!fromWindow(e) || typeof h !== 'number' || h < 0 || h > 400) return;
    top = Math.round(h);
    barBottom = typeof bar === 'number' && bar > 0 && bar <= top ? Math.round(bar) : top;
    layout();
  });
  ipcMain.handle('main-view:open', (e, section: unknown, path?: unknown) => {
    if (!fromWindow(e)) return false;
    if (isMainSection(section)) return openMainView(section, { path: path === undefined ? undefined : (safeSitePath(path) ?? undefined) });
    const p = safeSitePath(path);
    return p ? openMainView(sectionOfUrl(p) ?? (isWebSection(state.section) ? state.section : 'profile'), { path: p }) : false;
  });
  /** A place name in the feed: the map, at that place. From the feed window, so not limited to the main window. */
  ipcMain.handle('open-map-at', (_e, placeId: unknown) => {
    const path = placePath(placeId);
    return { success: !!path && openMainView('map', { path }) };
  });
  /** The website wants to renew its login (webcontents-view-preload.ts). */
  ipcMain.handle('site-login:renew', async (e) => {
    if ((e.sender !== getSiteContents() && !extraViews.has(e.sender)) || !senderMayHaveSignIn(e)) return null;
    return answerRenewal((await siteRefreshCookies()).map((c) => c.value), siteLogin);
  });
  registerSearchDropIpc({
    window: getWebContentWindow,
    top: () => barBottom,
    open: (p) => openMainView(sectionOfUrl(p) ?? (isWebSection(state.section) ? state.section : 'profile'), { path: p }),
  });
  ipcMain.on('main-view:retry', (e) => fromWindow(e) && state.web.phase !== 'ready' && ((attempts = 0), load()));
}
