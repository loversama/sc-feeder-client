/**
 * Electron side of the native Telemetry page: IPC, the pop-out window and the player list.
 * The page lives in the main content window (web-content.html) and in up to four separate windows
 * (telemetry.html); only those, showing our own files, are answered.
 */
import { gameFolderFound } from '../channel-manager';
import { app, BrowserWindow, ipcMain, net, screen, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main';
import * as logger from '../logger';
import { keepGround } from '../theme-ground';
import { isConnected } from '../server-connection';
import { getFreshAccessToken, getAuthStatus, getLoggedInUser, getAccountHandle, getRefreshToken } from '../auth-manager';
import { ownerOf } from '../login-keeper';
import { SERVER_API_URL } from '../server-config';
import { getIconPath, getMainWindow, getPreloadPath, getWebContentWindow } from '../window-manager';
import { getLastLoggedInUser, getProfileCache, getTelemetrySettings } from '../config-manager';
import { openFromTelemetry, openMainView, openOwnPlace } from '../main-view';
import { isEventPage, isWikiPage, isPeoplePage } from '../../../shared/main-view';
import { siteUrl } from '../site-guard';
import { createWikiIndex, isGearPage } from '../wiki-index';
import { openWikiWindow, registerWikiWindowIpc } from '../wiki-window';
import { placeLink } from '../../../shared/places';
import { hasSavedPlace, keepPlace, noteShowing, shownIn, trackWindow, type WindowKey } from '../window-places';
import { monitorOf } from '../../../shared/window-places';
import { besides, freeSlot, roomBeside, telemetryKey } from '../../../shared/telemetry/windows';
import { getActiveChannelName } from '../channel-manager';
import { diagnoseGame, getGameDetection, isGameRunning, onGamePoll, unwatchGame, watchGame } from '../game-state';
import { figureBody } from '../body-choice-app';
import { kitStore } from '../kit-live';
import { answerShipService, getTelemetryService, getGameSetup } from './telemetry-manager';
import { isTrustedControlSender } from './game-control-security';
import { TelemetryPageFeed, type FeedSource } from './page-feed';
import { LogMoments } from './log-moments';
import { getCurrentEventStore, getGlobalKillEvents } from '../event-processor';
import type { KillEvent } from '../../../shared/types';
import { createPageApi } from './page-api';
import { PARTY_BOARD } from './page-party-board';
import { LastWornStore } from '../last-worn';
import { ONLY_PLAYER, wornFromBackups } from '../worn-backups';
import { nameOfItem } from '../item-names';
import { local3dGear, startLocal3d } from '../local3d';
import { getCurrentLocation } from '../log-parser';
import { TelemetryPeople } from './page-people';
import { TelemetryRoster } from './page-roster';
import { PageCrew } from './page-crew';
import { BodycamWall } from './page-bodycams';
import { LastShipLive } from './page-lastship';
import { shareParty } from './page-party-board';
import { getLogParty, onLogParty } from '../log-party';
import { createWallBridge } from './page-wall-bridge';
import { camVitals, type CamVitals } from '../../../shared/telemetry/bodycam-types';
import { buildRow, type BoardEvent, type Live } from '../../../shared/telemetry/live-model';
import { getFrontendSocket, needFrontend, renewFrontend } from '../frontend-connection';
import { getOwnCamStatus } from '../bodycam-manager';
import type { TelemetryPageFrame, TelemetryPerson } from '../../../shared/telemetry/page-types';

const MODULE_NAME = 'TelemetryPage';

let feed: TelemetryPageFeed | null = null;
/** The player's own Game.log moments for the page's timeline (this PC only). */
const logMoments = new LogMoments();
let logAttached = false;
let people: TelemetryPeople | null = null;
/** Org and Party views (only while a page shows one). */
let roster: TelemetryRoster | null = null;
/** Body-cam stills and live view for the page's Body cams widget (only while a page shows it). */
let cams: BodycamWall | null = null;
/** The ship you left, live while a friend is in it (only while a page shows the ship). */
let lastShipLive: LastShipLive | null = null;
let accountChanged = () => {};
const accountListeners = new Set<() => void>();
const colourListeners = new Set<() => void>();
/** The separate windows by their number, oldest first. */
const popouts = new Map<number, BrowserWindow>();
/** Who to open first in a window that was just asked for, by its number. */
const opening = new Map<number, TelemetryPerson>();
let cfgEnabled: boolean | null = null;
let hasPassphrase: boolean | null = null;
/** While a page is up and nothing streams, the game's files are looked at again: they change as the player acts. */
let cfgTimer: NodeJS.Timeout | null = null;
const wired = new Set<number>();
/** Player to open as soon as the main window's page asks (it may still be loading). null = nobody, or your own. */
let pending: TelemetryPerson | null = null;
/** Pages that have asked: from then on they are told directly. */
const listening = new Set<number>();

const openPopouts = (): Array<{ slot: number; win: BrowserWindow }> => [...popouts].filter(([, w]) => !w.isDestroyed()).map(([slot, win]) => ({ slot, win }));
/** Every window that shows the page. */
const pageWindows = (): BrowserWindow[] => {
  const main = getWebContentWindow();
  return [...(main && !main.isDestroyed() ? [main] : []), ...openPopouts().map((p) => p.win)];
};
/** The separate window a request comes from; null = the main window. */
const popoutOf = (webContentsId: number) => openPopouts().find((p) => p.win.webContents.id === webContentsId) ?? null;

function trusted(e: IpcMainInvokeEvent | IpcMainEvent, withFeed = false): boolean {
  const windows = [...pageWindows(), withFeed ? getMainWindow() : null];
  const frame = e.senderFrame;
  return isTrustedControlSender(
    { webContentsId: e.sender.id, frameUrl: frame?.url, isMainFrame: !!frame && frame.parent === null },
    {
      trustedWebContentsIds: windows.filter((w) => w && !w.isDestroyed()).map((w) => w!.webContents.id),
      appFileRoot: pathToFileURL(path.join(app.getAppPath(), 'dist')).href + '/',
      devServerUrl: process.env['VITE_DEV_SERVER_URL'] || null,
    },
  );
}

function handle(channel: string, fn: (e: IpcMainInvokeEvent, ...args: any[]) => unknown, withFeed = false): void {
  ipcMain.handle(channel, (e, ...args) => {
    if (!trusted(e, withFeed)) throw new Error('Not available here');
    return fn(e, ...args);
  });
}

async function refreshCfg(): Promise<void> {
  try {
    ({ on: cfgEnabled, passphrase: hasPassphrase } = await getGameSetup());
  } catch {
    cfgEnabled = hasPassphrase = null;
  }
}

function watchSetup(on: boolean): void {
  if (!on) {
    if (cfgTimer) clearInterval(cfgTimer);
    cfgTimer = null;
  } else {
    cfgTimer ??= setInterval(() => {
      if (getTelemetryService()?.status !== 'streaming') void refreshCfg();
    }, 2000);
  }
}

/** Follow the event store once it exists (it starts after the page feed). Cheap to call again. */
function attachLog(): void {
  if (logAttached) return;
  const store = getCurrentEventStore();
  if (!store) return;
  logAttached = true;
  const onRow = (e: KillEvent) => {
    if (logMoments.add(e)) feed?.logChanged();
  };
  store.on('event-added', onRow);
  store.on('event-updated', onRow);
  void getGlobalKillEvents(200)
    .then((rows) => {
      let changed = false;
      for (const e of rows) if (logMoments.add(e)) changed = true; // add() leaves out other sessions' rows
      if (changed) feed?.logChanged();
    })
    .catch((err) => logger.warn(MODULE_NAME, 'Could not read the recent feed rows for the timeline', err));
}

function getFeed(): TelemetryPageFeed | null {
  const service = getTelemetryService();
  if (!service) return null;
  attachLog();
  if (!feed) service.on('status', tellFeed);
  const source: FeedSource = {
    get status() { return service.status; },
    get state() { return service.state as unknown as FeedSource['state']; },
    get recentEvents() { return service.recentEvents; },
    get local() { return service.local as unknown as FeedSource['local']; },
    get lastShip() { return service.lastShip; },
    log: logMoments,
    on: (event, cb) => service.on(event, cb),
    off: (event, cb) => service.off(event, cb),
  };
  return (feed ??= new TelemetryPageFeed({
    source,
    channel: () => getActiveChannelName(),
    setup: () => ({ gameRunning: isGameRunning(), folderFound: gameFolderFound(), cfgEnabled, passphrase: hasPassphrase, error: service.status === 'passphrase_needed' ? service.lastError : null }),
  }));
}

/** Requests as the signed-in player, all under /api (page-api.ts; the token stays in this process). */
const pageApi = createPageApi({ base: SERVER_API_URL, token: () => getFreshAccessToken(), warn: (m) => logger.warn(MODULE_NAME, m) });

let wiki: ReturnType<typeof createWikiIndex> | null = null;
/** The player themselves, or one this PC has looked up on RSI and found (the feed's profile cache). Nothing is asked anywhere. */
const knownPlayer = (handle: string): boolean => {
  const low = handle.toLowerCase();
  // the player's own handle: signed in on the website, so they have a page
  if (low === getLastLoggedInUser()?.toLowerCase()) return true;
  const data = Object.entries(getProfileCache()).find(([name]) => name.toLowerCase() === low)?.[1].data as Record<string, unknown> | undefined;
  return ['attackerEnlisted', 'victimEnlisted', 'attackerRsiRecord', 'victimRsiRecord'].some((k) => typeof data?.[k] === 'string' && data[k] !== '' && data[k] !== '-');
};
const getWiki = () => (wiki ??= createWikiIndex({ base: siteUrl(), file: path.join(app.getPath('userData'), 'wiki-index.json'), knownPlayer, warn: (m) => logger.warn(MODULE_NAME, m) }));

/** The kinds the search has to be asked for, from the website's index. */
export const searchWith = (): string => getWiki().searchWith();

/** The setting was changed: every window that draws the figure hears of it. */
export function tellFigureColours(): void {
  const colours = getTelemetrySettings().figureColours;
  for (const w of pageWindows()) w.webContents.send('telemetry-page:figure-colours-changed', colours);
  for (const heard of colourListeners) heard();
}

let boards: ReturnType<typeof shareParty> | null = null;
const getBoards = () => (boards ??= shareParty(pageApi.get));

let wall: ReturnType<typeof createWallBridge> | null = null;
const getWall = () =>
  (wall ??= createWallBridge({
    isSignedIn: () => getAuthStatus().isAuthenticated,
    selfId: () => getAuthStatus().userId,
    get: getBoards(),
    getBytes: pageApi.getBytes,
    socket: () => getFrontendSocket() as any,
    need: (on) => needFrontend('wall', on && getAuthStatus().isAuthenticated),
  }));

function getPeople(): TelemetryPeople {
  return (people ??= new TelemetryPeople({
    isSignedIn: () => getAuthStatus().isAuthenticated,
    selfId: () => getAuthStatus().userId,
    get: getBoards(),
  }));
}

let crew: PageCrew | null = null;
function getCrew(): PageCrew {
  return (crew ??= new PageCrew({ isSignedIn: () => getAuthStatus().isAuthenticated, selfId: () => getAuthStatus().userId, get: getBoards() }));
}

function getRoster(): TelemetryRoster {
  return (roster ??= new TelemetryRoster({
    isSignedIn: () => getAuthStatus().isAuthenticated,
    selfId: () => getAuthStatus().userId,
    get: getBoards(),
  }));
}

function getLastShipLive(): LastShipLive {
  return (lastShipLive ??= new LastShipLive({ isSignedIn: () => getAuthStatus().isAuthenticated, get: getBoards() }));
}

function getCams(): BodycamWall {
  return (cams ??= new BodycamWall({
    isSignedIn: () => getAuthStatus().isAuthenticated,
    selfId: () => getAuthStatus().userId,
    get: getBoards(),
    getBytes: pageApi.getBytes,
    socket: () => getFrontendSocket() as any,
    need: (on) => needFrontend('cams', on && getAuthStatus().isAuthenticated),
    // Vitals from the org live boards the player can already read (only their own shared telemetry reaches them).
    vitals: async (tags) => {
      const out = new Map<string, CamVitals>();
      const now = Date.now();
      for (const tag of tags) {
        const r = await getBoards()(`/telemetry/board/org/${encodeURIComponent(tag)}`);
        if (r?.status !== 200) continue;
        const timeline: Array<BoardEvent & { userId: string }> = Array.isArray(r.body?.timeline) ? r.body.timeline : [];
        for (const p of Array.isArray(r.body?.players) ? (r.body.players as Live[]) : []) {
          if (!p?.userId || out.has(p.userId)) continue;
          try {
            out.set(p.userId, camVitals(buildRow(p, { now, events: timeline.filter((e) => e.userId === p.userId) })));
          } catch {
            /* a row we cannot read: no vitals for it */
          }
        }
      }
      return out;
    },
    selfCam: getOwnCamStatus,
  }));
}

/** No window has this id. */
const DISPLAYS = -1;
/** The same telemetry and the same requests for the displays on this PC (electron/modules/display). */
export const pageForDisplays = {
  whole: (): TelemetryPageFrame | null => getFeed()?.snapshot() ?? null,
  /** null = nobody looks any more. */
  follow: (send: ((f: TelemetryPageFrame) => void) | null): void => {
    const f = getFeed();
    if (send) f?.subscribe(DISPLAYS, send, true);
    else f?.unsubscribe(DISPLAYS);
    if (f?.running) watchGame('telemetry-page');
    else unwatchGame('telemetry-page');
    watchSetup(!!f?.running);
    if (send) void refreshCfg();
  },
  get: (path: string) => getBoards()(path),
  getBytes: pageApi.getBytes,
  onAccount: (heard: () => void): void => void accountListeners.add(heard),
  onFigureColours: (heard: () => void): void => void colourListeners.add(heard),
};

function asPerson(x: unknown): TelemetryPerson | null {
  const p = x as Partial<TelemetryPerson> | null;
  if (!p || typeof p.userId !== 'string' || typeof p.org !== 'string') return null;
  return { userId: p.userId.slice(0, 64), org: p.org.slice(0, 32), username: String(p.username ?? '').slice(0, 64), ship: '', receivedAt: '' };
}

/** Open the page in the main window on your own telemetry (null) or a player's. */
export function openTelemetry(person: TelemetryPerson | null): boolean {
  pending = null;
  const ok = openMainView('telemetry');
  const w = getWebContentWindow();
  if (!ok || !w || w.isDestroyed()) return false;
  if (listening.has(w.webContents.id)) w.webContents.send('telemetry-page:show', person);
  else pending = person;
  return true;
}

/** Whose telemetry a window showed when it was last open; null = your own. */
export const savedPerson = (key: WindowKey): TelemetryPerson | null => asPerson({ ...shownIn(key) });

/** The feed window shows a live dot on its Telemetry button. */
function tellFeed(status: string): void {
  const w = getMainWindow();
  if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:live-changed', status === 'streaming');
}

/** Drop everything held for a window when it closes or reloads. */
function wire(e: IpcMainInvokeEvent | IpcMainEvent): number {
  const wc = e.sender;
  const id = wc.id;
  if (!wired.has(id)) {
    wired.add(id);
    const drop = () => {
      feed?.unsubscribe(id);
      people?.unwatch(id);
      roster?.hide(id);
      crew?.hide(id);
      lastShipLive?.hide(id);
      cams?.hide(id);
      wall?.close(id);
      listening.delete(id);
      if (!feed?.running) {
        unwatchGame('telemetry-page');
        watchSetup(false);
      }
    };
    wc.on('did-start-navigation', (d: any) => d?.isMainFrame !== false && d?.isSameDocument !== true && drop());
    wc.once('destroyed', () => {
      drop();
      wired.delete(id);
    });
  }
  return id;
}

export function registerTelemetryPageIpc(): void {
  startLocal3d((channel, value) => {
    for (const w of pageWindows()) w.webContents.send(channel, value);
  }, {
    where: () => {
      const now = getTelemetryService()?.local.snapshot(Date.now());
      const log = getCurrentLocation();
      return { here: now?.where?.path.slice(-1)[0] ?? (log === 'Unknown' ? null : log), to: now?.trip?.target ?? null };
    },
    party: {
      read: () => (getAuthStatus().isAuthenticated ? pageApi.get(PARTY_BOARD) : Promise.resolve(null)),
      members: () => {
        const { names, marked } = getLogParty();
        return names.length || marked ? `${[...names].sort().join()}|${marked}` : '';
      },
      changed: onLogParty,
    },
  });
  handle('telemetry-page:get', async () => {
    await refreshCfg();
    return getFeed()?.snapshot() ?? null;
  });
  ipcMain.on('telemetry-page:subscribe', (e, visible: unknown) => {
    const f = getFeed();
    if (!f || !trusted(e)) return;
    const wc = e.sender;
    const id = wire(e);
    f.subscribe(id, (frame) => !wc.isDestroyed() && wc.send('telemetry-page:frame', frame), visible === true, true);
    if (f.running) watchGame('telemetry-page');
    else unwatchGame('telemetry-page');
    watchSetup(f.running);
    if (visible === true) void refreshCfg();
  });
  ipcMain.on('telemetry-page:frame-seen', (e) => feed?.seen(e.sender.id));
  ipcMain.on('telemetry-page:unsubscribe', (e) => {
    feed?.unsubscribe(e.sender.id);
    if (!feed?.running) {
      unwatchGame('telemetry-page');
      watchSetup(false);
    }
  });

  handle('telemetry-page:people', () => getPeople().list(), true);
  /** From the feed: your own telemetry (null) or a player's. */
  handle('telemetry-page:open', (_e, p: unknown) => {
    return openTelemetry(asPerson(p));
  }, true);
  /** A place name on the page was clicked: its id, never an address. */
  handle('telemetry-page:place', (_e, id: unknown) => {
    const link = placeLink(id);
    return link ? openOwnPlace(link) : false;
  });
  handle('telemetry-page:service-answer', (_e, id: unknown, answer: unknown) =>
    typeof id === 'string' && id.length <= 64 ? answerShipService(id, answer === 'yes' || answer === 'no' ? answer : null) : false);
  handle('telemetry-page:take-pending', (e) => {
    const own = popoutOf(e.sender.id);
    if (own) {
      const asked = opening.get(own.slot);
      opening.delete(own.slot);
      return asked ?? savedPerson(telemetryKey(own.slot));
    }
    listening.add(wire(e));
    const p = pending;
    pending = null;
    return p;
  });
  // Another account sees other people: forget the list and stop watching.
  // The sign-in is not read yet here: the first report is not a change of account.
  let account: string | null | undefined;
  ipcMain.on('auth-status-changed-internal', () => {
    const now = getAuthStatus().userId;
    const first = account === undefined;
    if (now === account) return;
    account = now;
    if (first) return;
    boards?.forget();
    people?.reset();
    roster?.reset();
    crew?.reset();
    lastShipLive?.reset();
    cams?.reset();
    wall?.reset();
    renewFrontend(getAuthStatus().isAuthenticated);
    accountChanged();
    for (const heard of accountListeners) heard();
    for (const w of pageWindows()) w.webContents.send('telemetry-page:show', null);
  });
  handle('telemetry-page:live', () => getTelemetryService()?.status === 'streaming', true);

  /** The player's own gear from the Game.log: this PC only, to our own page. */
  handle('telemetry-page:kit', () => kitStore.kit);
  let worn: LastWornStore | null = null;
  const lastWorn = () => (worn ??= new LastWornStore(path.join(app.getPath('userData'), 'last-worn.json')));
  const keepWorn = () => lastWorn().save(getAuthStatus().userId, kitStore.kit, kitStore.seenAt);
  // the time of the last look counts too, not only the last change of gear
  setInterval(keepWorn, 60_000).unref?.();
  // another account or none: the store sees to the file, the page asks again
  accountChanged = () => {
    lastWorn().get(getAuthStatus().userId);
    for (const w of pageWindows()) w.webContents.send('telemetry-page:kit-changed', kitStore.kit);
  };
  /** Accounts whose older logs were read this run. */
  const searched = new Map<string | null, Promise<void>>();
  const searchBackups = async () => {
    const { userId } = getAuthStatus();
    // signed in without a game name, older logs count only when they all name one player
    const who = userId ? (getLoggedInUser()?.rsiHandle || ONLY_PLAYER) : null;
    if (!kitStore.logPath) return;
    let search = searched.get(userId);
    if (!search) {
      search = wornFromBackups(kitStore.logPath, who, nameOfItem).then((found) => {
        if (found && getAuthStatus().userId === userId) lastWorn().save(userId, found.kit, found.at, typeof who === 'string');
      });
      searched.set(userId, search);
    }
    await search;
  };
  handle('telemetry-page:last-worn', async () => {
    keepWorn();
    if (!lastWorn().get(getAuthStatus().userId)) await searchBackups().catch((err) => logger.warn(MODULE_NAME, `Older logs not read: ${(err as Error).message}`));
    return lastWorn().get(getAuthStatus().userId);
  });
  kitStore.onChange((kit) => {
    keepWorn();
    for (const w of pageWindows()) w.webContents.send('telemetry-page:kit-changed', kit);
  });

  /** Models of the gear worn, for the figure: fetched by class, kept on this PC (gear-models.ts). */
  handle('telemetry-page:figure-colours', () => getTelemetrySettings().figureColours);
  handle('telemetry-page:gear', (_e, classes: unknown, body: unknown, mine: unknown) => local3dGear().set(Array.isArray(classes) ? classes.slice(0, 64) : [], body, mine !== false));
  // Male or female: the player's own choice, kept with the account (body-choice.ts).
  handle('telemetry-page:body', () => {
    void figureBody().sync();
    return figureBody().current();
  });
  handle('telemetry-page:body-choose', (_e, body: unknown) => void figureBody().choose(body));
  handle('telemetry-page:body-old', (_e, body: unknown) => void figureBody().takeOld(body));
  handle('telemetry-page:gear-file', (_e, name: unknown, again: unknown) => local3dGear().file(name, again));
  handle('telemetry-page:wiki-paths', (_e, classes: unknown) => getWiki().paths(Array.isArray(classes) ? classes : []));
  handle('telemetry-page:wiki-open', (_e, page: unknown) => isGearPage(page) && openFromTelemetry(page));
  // The feed, the timeline and the event details: which names have a page, and opening one in the wiki window.
  registerWikiWindowIpc();
  ipcMain.handle('event-page:links', (_e, asks: unknown) => (Array.isArray(asks) ? getWiki().pages(asks) : {}));
  ipcMain.handle('event-page:open', (_e, page: unknown) => isWikiPage(page) && openWikiWindow(page));
  // A feed entry's own page. False without a connection to the server: the feed then opens its details window.
  ipcMain.handle('event-page:event', (_e, id: unknown) => {
    const page = `/event/${String(id)}`;
    return isEventPage(page) && net.isOnline() && isConnected() && openWikiWindow(page);
  });
  handle('telemetry-page:site-open', (_e, page: unknown) => isPeoplePage(page) && openFromTelemetry(page));
  // The own log's party, for the Party page: these names go to that window and nowhere else.
  handle('telemetry-page:own-party', () => (isGameRunning() ? getLogParty() : null));
  handle('telemetry-page:account-handle', () => getAccountHandle());
  // Whose choices the page shows; known from the stored login, also while the server is away. null = signed out or guest.
  handle('telemetry-page:account-id', () => ownerOf(getRefreshToken()));
  // "Not you?": the name is the one the server itself said this account plays under.
  handle('telemetry-page:party-not-me', (_e, name: unknown) => typeof name === 'string' && name.length > 0 && name.length <= 64 && pageApi.post('/telemetry/board/party/not-me', { name }));

  /** `resting`: nobody is looking for now (hidden or minimised); who the window shows stays remembered. */
  handle('telemetry-page:watch', (e, p: TelemetryPerson | null, resting?: unknown) => {
    const wc = e.sender;
    const id = wire(e);
    const person = asPerson(p);
    if (resting !== true) {
      const own = popoutOf(wc.id);
      remember(own ? telemetryKey(own.slot) : 'main', person);
    }
    if (!person) return getPeople().unwatch(id);
    getPeople().watch(id, person, (f) => !wc.isDestroyed() && wc.send('telemetry-page:person', f));
  });

  // Org / Party view: who is live, only while a page shows it.
  ipcMain.on('telemetry-page:roster', (e, kind: unknown, tag: unknown) => {
    if (!trusted(e)) return;
    const wc = e.sender;
    if (kind !== 'org' && kind !== 'party') return roster?.hide(wc.id);
    getRoster().show(wire(e), kind, typeof tag === 'string' ? tag.slice(0, 32) : '', (r) => !wc.isDestroyed() && wc.send('telemetry-page:roster', r));
  });

  // Who shares your ship: asked only while a page shows the ship or the crew.
  ipcMain.on('telemetry-page:crew', (e, on: unknown) => {
    if (!trusted(e)) return;
    const wc = e.sender;
    if (on !== true) return crew?.hide(wc.id);
    getCrew().show(wire(e), (c) => !wc.isDestroyed() && wc.send('telemetry-page:crew', c));
  });

  ipcMain.on('telemetry-page:lastship', (e, on: unknown) => {
    if (!trusted(e)) return;
    const wc = e.sender;
    if (on !== true) return lastShipLive?.hide(wc.id);
    getLastShipLive().show(wire(e), (s) => !wc.isDestroyed() && wc.send('telemetry-page:lastship', s));
  });

  // Body cams widget: stills only while a page shows it; live only while that page watches someone.
  ipcMain.on('telemetry-page:cams', (e, visible: unknown) => {
    if (!trusted(e)) return;
    const wc = e.sender;
    const id = wire(e);
    if (visible === true) getCams().show(id, (w) => !wc.isDestroyed() && wc.send('telemetry-page:cams', w), (l) => !wc.isDestroyed() && wc.send('telemetry-page:cam-live', l));
    else cams?.hide(id);
  });
  handle('telemetry-page:cam-watch', (e, userId: unknown) => {
    if (typeof userId === 'string' && userId.length <= 64) getCams().watch(e.sender.id, userId);
  });
  handle('telemetry-page:cam-unwatch', (e) => cams?.unwatch(e.sender.id));

  // The body cam wall: allow-listed requests and socket messages, only while a page shows it.
  handle('telemetry-page:wall-open', (e) => {
    const wc = e.sender;
    return getWall().open({ id: wire(e), send: (event, data) => !wc.isDestroyed() && wc.send('telemetry-page:wall-event', event, data) });
  });
  handle('telemetry-page:wall-close', (e) => wall?.close(e.sender.id));
  handle('telemetry-page:wall-get', (_e, p: unknown) => getWall().get(p));
  handle('telemetry-page:wall-bytes', (_e, p: unknown) => getWall().getBytes(p));
  handle('telemetry-page:wall-emit', (e, event: unknown, payload: unknown) => getWall().emit(e.sender.id, event, payload));
  handle('telemetry-page:wall-self', () => getOwnCamStatus());

  /** `tab` and `person`: what the page shows where the button was clicked; the new window opens on that. */
  handle('telemetry-page:popout', (_e, tab: unknown, person: unknown) =>
    openTelemetryPopout(typeof tab === 'string' && /^[a-z-]{1,16}$/.test(tab) ? { tab, person: asPerson(person) } : {}));
  handle('telemetry-page:popout-state', (e) => {
    const own = popoutOf(e.sender.id);
    return { open: openPopouts().length > 0, onTop: own?.win.isAlwaysOnTop() ?? false };
  });
  handle('telemetry-page:on-top', (e, on: unknown) => {
    const win = popoutOf(e.sender.id)?.win;
    win?.setAlwaysOnTop(on === true);
    return win?.isAlwaysOnTop() ?? false;
  });
}

/** Who a window shows, for the next start. A party member is not kept: the party and its ids do not last. */
function remember(key: WindowKey, person: TelemetryPerson | null): void {
  const { userId: _u, org: _o, username: _n, ...rest } = shownIn(key);
  noteShowing(key, person?.org ? { ...rest, userId: person.userId, org: person.org, username: person.username } : rest);
}

/** After the service exists: trends are sampled from the first frame, not from the first visit. */
export const startTelemetryPageFeed = (): void => void getFeed();

/** The separate windows that are open, by their number. */
export const getTelemetryPopouts = openPopouts;

function toFront(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.focus();
}

/**
 * A window with a saved place goes there, moved a little only when another one stands exactly there. A new one goes
 * beside the app's windows where a screen has room, so that they all stay in sight; else a little off the newest one.
 * true = it was put somewhere, not left where trackWindow had it.
 */
function placeNew(win: BrowserWindow, others: BrowserWindow[]): boolean {
  const open = others.map((w) => w.getNormalBounds());
  if (hasSavedPlace(win)) {
    const want = win.getNormalBounds();
    const at = besides(want, open, monitorOf(want, screen.getAllDisplays()).workArea);
    if (at === want) return false;
    win.setBounds(at);
    return true;
  }
  const inSight = (w: BrowserWindow | null): w is BrowserWindow => !!w && !w.isDestroyed() && w.isVisible() && !w.isMinimized();
  const big = getWebContentWindow();
  const main = inSight(big) ? [big.getBounds()] : [];
  const feed = getMainWindow();
  const small = inSight(feed) ? [feed.getBounds()] : [];
  const displays = screen.getAllDisplays();
  const home = monitorOf(main[0] ?? small[0] ?? win.getNormalBounds(), displays);
  const areas = [home, ...displays.filter((d) => d !== home)].map((d) => d.workArea);
  // the feed is kept in sight too where that leaves room, the big window before it
  const size = win.getNormalBounds();
  const room = main.length || small.length ? (roomBeside(size, [...main, ...small, ...open], areas) ?? (main.length ? roomBeside(size, [...main, ...open], areas) : null)) : null;
  const newest = others[others.length - 1];
  if (!room && !newest) return false;
  const want = newest?.getNormalBounds();
  win.setBounds(room ?? besides(want!, open, monitorOf(want!, displays).workArea));
  return true;
}

/**
 * The page in a window of its own, with its own size, position, tab and player, up to four of them. Without a
 * `slot` the next free number opens; with all open, the newest comes to the front.
 */
export function openTelemetryPopout(o: { slot?: number; tab?: string; person?: TelemetryPerson | null } = {}): boolean {
  const others = openPopouts();
  const newest = others[others.length - 1]?.win;
  const slot = o.slot ?? freeSlot(others.map((p) => p.slot));
  const there = others.find((p) => p.slot === slot)?.win ?? (slot === null ? newest : undefined);
  if (there || slot === null) {
    if (there) toFront(there);
    return true;
  }
  const key = telemetryKey(slot);
  if (o.tab) {
    remember(key, o.person ?? null);
    if (o.person) opening.set(slot, o.person);
    else opening.delete(slot);
  }
  const win = new BrowserWindow({
    width: 1280,
    height: 800,
    minWidth: 380,
    minHeight: 600,
    title: 'VOIDLOG.GG Telemetry',
    icon: getIconPath() || undefined,
    frame: false,
    titleBarStyle: 'hidden',
    autoHideMenuBar: true,
    show: false,
    backgroundColor: '#0b0b0e',
    webPreferences: { preload: getPreloadPath('preload.mjs'), contextIsolation: true, nodeIntegration: false, devTools: !app.isPackaged, spellcheck: false },
  });
  popouts.set(slot, win);
  keepGround(win, '#0b0b0e');
  const show = trackWindow(win, key, { min: { width: 380, height: 600 } });
  const placed = placeNew(win, others.map((p) => p.win));
  attachTitlebarToWindow(win);
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const query: Record<string, string> = { ...(slot > 1 ? { w: String(slot) } : {}), ...(o.tab ? { tab: o.tab } : {}) };
  const search = String(new URLSearchParams(query));
  const load = dev ? win.loadURL(`${dev}/telemetry.html${search ? `?${search}` : ''}`) : win.loadFile(path.join(app.getAppPath(), 'dist', 'telemetry.html'), { query });
  load.catch((err) => logger.error(MODULE_NAME, `Could not open the telemetry window: ${err}`));
  win.once('ready-to-show', () => {
    show();
    // where it was put is kept at once, so that it comes back there also when it is never moved
    if (placed) keepPlace(win);
  });
  const tell = () => {
    const w = getWebContentWindow();
    if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:popout-changed', openPopouts().length > 0);
  };
  win.on('closed', () => {
    if (popouts.get(slot) !== win) return;
    popouts.delete(slot);
    tell();
  });
  tell();
  return true;
}
