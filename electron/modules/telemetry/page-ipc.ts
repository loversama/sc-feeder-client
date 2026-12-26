/**
 * Electron side of the native Telemetry page: IPC, the pop-out window and the player list.
 * The page lives in the main content window (web-content.html) and in the pop-out (telemetry.html);
 * only those two, showing our own files, are answered.
 */
import { app, BrowserWindow, ipcMain, net, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { existsSync, statfsSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { freemem } from 'node:os';
import path from 'node:path';
import { attachTitlebarToWindow } from 'custom-electron-titlebar/main';
import * as logger from '../logger';
import { isConnected } from '../server-connection';
import { getFreshAccessToken, getAuthStatus, getLoggedInUser, getAccountHandle } from '../auth-manager';
import { SERVER_API_URL } from '../server-config';
import { getIconPath, getMainWindow, getPreloadPath, getWebContentWindow } from '../window-manager';
import { getCurrentLogPath, getGameRoot, getLastLoggedInUser, getLocal3dYes, getProfileCache, getTelemetrySettings } from '../config-manager';
import { openFromTelemetry, openMainView, openOwnPlace } from '../main-view';
import { isEventPage, isWikiPage, isPeoplePage } from '../../../shared/main-view';
import { siteUrl } from '../site-guard';
import { createWikiIndex, isGearPage } from '../wiki-index';
import { openWikiWindow, registerWikiWindowIpc } from '../wiki-window';
import { placeLink } from '../../../shared/places';
import { noteShowing, shownIn, trackWindow, type WindowKey } from '../window-places';
import { getActiveChannelName } from '../channel-manager';
import { diagnoseGame, getGameDetection, isGameRunning, onGamePoll, unwatchGame, watchGame } from '../game-state';
import { kitStore } from '../kit-live';
import { answerShipService, getTelemetryService, getUserCfgStatus } from './telemetry-manager';
import { isTrustedControlSender } from './game-control-security';
import { TelemetryPageFeed, type FeedSource } from './page-feed';
import { LogMoments } from './log-moments';
import { getCurrentEventStore, getGlobalKillEvents } from '../event-processor';
import type { KillEvent } from '../../../shared/types';
import { createPageApi } from './page-api';
import { LastWornStore } from '../last-worn';
import { ONLY_PLAYER, wornFromBackups } from '../worn-backups';
import { nameOfItem } from '../item-names';
import { createGearModels, localGearModels, type GearModels } from '../gear-models';
import { builtGearModels, buildWaits, gearBuildOn, type Builder } from '../gear-build';
import { allGear } from '../gear-queue';
import { gameArchive, helperProgram } from '../local3d-paths';
import { stopLocal3d, whenStopping } from '../local3d-stop';
import itemNames from '../../../shared/data/item-names.json';
import { TelemetryPeople } from './page-people';
import { TelemetryRoster } from './page-roster';
import { PageCrew } from './page-crew';
import { BodycamWall } from './page-bodycams';
import { LastShipLive } from './page-lastship';
import { shareParty } from './page-party-board';
import { getLogParty } from '../log-party';
import { createWallBridge } from './page-wall-bridge';
import { camVitals, type CamVitals } from '../../../shared/telemetry/bodycam-types';
import { buildRow, type BoardEvent, type Live } from '../../../shared/telemetry/live-model';
import { getFrontendSocket, needFrontend, renewFrontend } from '../frontend-connection';
import { getOwnCamStatus } from '../bodycam-manager';
import type { TelemetryPerson } from '../../../shared/telemetry/page-types';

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
let gear: GearModels | null = null;
let accountChanged = () => {};
let popout: BrowserWindow | null = null;
let cfgEnabled: boolean | null = null;
const wired = new Set<number>();
/** Player to open as soon as the main window's page asks (it may still be loading). null = nobody, or your own. */
let pending: TelemetryPerson | null = null;
/** Pages that have asked: from then on they are told directly. */
const listening = new Set<number>();

function trusted(e: IpcMainInvokeEvent | IpcMainEvent, withFeed = false): boolean {
  const windows = [getWebContentWindow(), popout, withFeed ? getMainWindow() : null];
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
    cfgEnabled = (await getUserCfgStatus()).enabled;
  } catch {
    cfgEnabled = null;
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
    setup: () => ({ gameRunning: isGameRunning(), cfgEnabled, error: service.status === 'passphrase_needed' ? service.lastError : null }),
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
  for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:figure-colours-changed', colours);
}

/** Models built here from the player's own game files (gear-build.ts). `yes`: the player asked for it. */
function builtGear(yes: boolean): GearModels {
  const work = process.env.VOIDLOG_GEAR_WORK || path.join(app.getPath('userData'), 'gear-local');
  const archive = () => (!app.isPackaged && process.env.VOIDLOG_ARCHIVE) || gameArchive({ root: getGameRoot(), logPath: getCurrentLogPath(), exists: existsSync });
  const models = builtGearModels({
    models: path.join(work, 'models'),
    open: async () => {
      const found = archive();
      if (!found) throw new Error('the game archive was not found');
      const { openBuilder } = await import('../../../helper/local3d/bake/builder.mjs');
      return openBuilder(work, {
        program: helperProgram({ packaged: app.isPackaged, resources: process.resourcesPath, appPath: app.getAppPath(), env: process.env }),
        archive: found,
        workerFile: path.join(app.getAppPath(), 'dist-electron', 'bake-worker.mjs'),
      });
    },
    gameRunning: buildWaits({ verdict: getGameDetection, check: diagnoseGame }),
    built: (classes) => {
      for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:gear-built', classes);
    },
    pending: (keys) => {
      for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:gear-pending', keys);
    },
    // only the state for now: the popup and the settings will show it
    waiting: (why) => {
      for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:gear-waiting', why);
    },
    archive: async () => {
      const found = archive();
      const s = found ? await stat(found).catch(() => null) : null;
      return s && { id: `${s.size}:${Math.round(s.mtimeMs)}`, writtenAt: s.mtimeMs };
    },
    // after the yes: every piece of gear, not only what a view shows (VOIDLOG_GEAR_ALL stands in for it in development)
    everything: yes || process.env.VOIDLOG_GEAR_ALL === '1'
      ? {
          classes: async () => allGear(Object.keys(itemNames)),
          own: () => Object.values(kitStore.kit.slots).flatMap((item) => (item?.cls ? [item.cls.toLowerCase()] : [])),
        }
      : undefined,
    // to see the waiting state: pretend this much memory is free
    freeBytes: () => Number(process.env.VOIDLOG_GEAR_FREE_BYTES || freemem()),
    // the models' folder may not be there yet: the app's data folder is on the same drive unless VOIDLOG_GEAR_WORK is set
    freeDisk: () => {
      if (process.env.VOIDLOG_GEAR_FREE_DISK) return Number(process.env.VOIDLOG_GEAR_FREE_DISK);
      try {
        const s = statfsSync(existsSync(work) ? work : path.dirname(work));
        return s.bavail * s.bsize;
      } catch {
        return Infinity;
      }
    },
    warn: (m) => logger.warn(MODULE_NAME, m),
  });
  watchGame('gear-build');
  onGamePoll((running) => models.gameChanged(running));
  whenStopping(() => models.dispose());
  app.on('before-quit', () => void stopLocal3d());
  return models;
}

/** A development build can draw from a folder of extracted models instead (VOIDLOG_GEAR_DIR). */
function getGear(): GearModels {
  if (!gear && gearBuildOn(app.isPackaged, process.env, getLocal3dYes())) gear = builtGear(getLocal3dYes());
  const local = !app.isPackaged && process.env.VOIDLOG_GEAR_DIR;
  return (gear ??= local
    ? localGearModels(local)
    : createGearModels({ base: SERVER_API_URL, dir: path.join(app.getPath('userData'), 'gear-models'), warn: (m) => logger.warn(MODULE_NAME, m) }));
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
    get: pageApi.get,
  }));
}

function getLastShipLive(): LastShipLive {
  return (lastShipLive ??= new LastShipLive({ isSignedIn: () => getAuthStatus().isAuthenticated, get: getBoards() }));
}

function getCams(): BodycamWall {
  return (cams ??= new BodycamWall({
    isSignedIn: () => getAuthStatus().isAuthenticated,
    selfId: () => getAuthStatus().userId,
    get: pageApi.get,
    getBytes: pageApi.getBytes,
    socket: () => getFrontendSocket() as any,
    need: (on) => needFrontend('cams', on && getAuthStatus().isAuthenticated),
    // Vitals from the org live boards the player can already read (only their own shared telemetry reaches them).
    vitals: async (tags) => {
      const out = new Map<string, CamVitals>();
      const now = Date.now();
      for (const tag of tags) {
        const r = await pageApi.get(`/telemetry/board/org/${encodeURIComponent(tag)}`);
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
      if (!feed?.running) unwatchGame('telemetry-page');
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
  handle('telemetry-page:get', async () => {
    await refreshCfg();
    return getFeed()?.snapshot() ?? null;
  });
  ipcMain.on('telemetry-page:subscribe', (e, visible: unknown) => {
    const f = getFeed();
    if (!f || !trusted(e)) return;
    const wc = e.sender;
    const id = wire(e);
    f.subscribe(id, (frame) => !wc.isDestroyed() && wc.send('telemetry-page:frame', frame), visible === true);
    if (f.running) watchGame('telemetry-page');
    else unwatchGame('telemetry-page');
    if (visible === true) void refreshCfg();
  });
  ipcMain.on('telemetry-page:unsubscribe', (e) => {
    feed?.unsubscribe(e.sender.id);
    if (!feed?.running) unwatchGame('telemetry-page');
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
    if (popout && e.sender.id === popout.webContents.id) return savedPerson('telemetry');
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
    for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:show', null);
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
    for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:kit-changed', kitStore.kit);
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
    for (const w of [getWebContentWindow(), popout]) if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:kit-changed', kit);
  });

  /** Models of the gear worn, for the figure: fetched by class, kept on this PC (gear-models.ts). */
  handle('telemetry-page:figure-colours', () => getTelemetrySettings().figureColours);
  handle('telemetry-page:gear', (_e, classes: unknown, body: unknown) => getGear().set(Array.isArray(classes) ? classes.slice(0, 64) : [], body));
  handle('telemetry-page:gear-file', (_e, name: unknown, again: unknown) => getGear().file(name, again));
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
  // "Not you?": the name is the one the server itself said this account plays under.
  handle('telemetry-page:party-not-me', (_e, name: unknown) => typeof name === 'string' && name.length > 0 && name.length <= 64 && pageApi.post('/telemetry/board/party/not-me', { name }));

  handle('telemetry-page:watch', (e, p: TelemetryPerson | null) => {
    const wc = e.sender;
    const id = wire(e);
    const person = asPerson(p);
    const key: WindowKey = popout && wc.id === popout.webContents.id ? 'telemetry' : 'main';
    const { userId: _u, org: _o, username: _n, ...rest } = shownIn(key);
    // a party member is not remembered for the next start: the party and its ids do not last
    noteShowing(key, person?.org ? { ...rest, userId: person.userId, org: person.org, username: person.username } : rest);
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

  handle('telemetry-page:popout', () => openTelemetryPopout());
  handle('telemetry-page:popout-state', () => ({ open: !!popout, onTop: popout?.isAlwaysOnTop() ?? false }));
  handle('telemetry-page:on-top', (_e, on: unknown) => {
    popout?.setAlwaysOnTop(on === true);
    return popout?.isAlwaysOnTop() ?? false;
  });
}

/** After the service exists: trends are sampled from the first frame, not from the first visit. */
export const startTelemetryPageFeed = (): void => void getFeed();

/** The page in its own window (second monitor). Remembers size and position; one at a time. */
export function openTelemetryPopout(): boolean {
  if (popout && !popout.isDestroyed()) {
    if (popout.isMinimized()) popout.restore();
    popout.focus();
    return true;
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
  popout = win;
  const show = trackWindow(win, 'telemetry', { min: { width: 380, height: 600 } });
  attachTitlebarToWindow(win);
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const load = dev ? win.loadURL(`${dev}/telemetry.html`) : win.loadFile(path.join(app.getAppPath(), 'dist', 'telemetry.html'));
  load.catch((err) => logger.error(MODULE_NAME, `Could not open the telemetry window: ${err}`));
  win.once('ready-to-show', show);
  const tell = (open: boolean) => {
    const w = getWebContentWindow();
    if (w && !w.isDestroyed()) w.webContents.send('telemetry-page:popout-changed', open);
  };
  win.on('closed', () => {
    popout = null;
    tell(false);
  });
  tell(true);
  return true;
}
