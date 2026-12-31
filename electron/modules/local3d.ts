/**
 * 3D from the player's own game files, as the app sees it: the yes, on and off, what the views draw from, and what
 * the button, the question and the settings are told (design: BUILD.md, "one button, one question").
 *
 * Everybody starts in 2D and nothing is built, or fetched as a model, before the player's yes. All paths are decided
 * here; no page hands one in.
 */
import { app, ipcMain, webContents, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron';
import { existsSync, statfsSync } from 'node:fs';
import fs from 'node:fs/promises';
import { freemem } from 'node:os';
import path from 'node:path';
import * as logger from './logger';
import { getCurrentLogPath, getGameRoot, getLocal3dOn, getLocal3dYes, setLocal3dOn, setLocal3dYes } from './config-manager';
import { diagnoseGame, getGameDetection, onGamePoll, watchGame } from './game-state';
import { kitStore } from './kit-live';
import { buildWishes } from './build-wishes';
import { partyReader } from './party-read';
import { PARTY_BOARD } from './telemetry/page-party-board';
import { firstColours, gearRank, placeRank, planetRank } from '../../shared/local3d-order';
import { getPlace } from '../../shared/places';
import { onPageAnswer } from './telemetry/page-api';
import { nameOfItem } from './item-names';
import { localGearModels, type GearModels } from './gear-models';
import { builtGearModels, buildWaits, gearBuildOn, type BuiltGearModels, type BuildWait } from './gear-build';
import { allGear } from './gear-queue';
import { gearPictures } from './gear-pictures';
import { gameArchive, helperProgram } from './local3d-paths';
import { stopLocal3d, whenStopping } from './local3d-stop';
import { openAsk, registerAskIpc, fromAsk } from './local3d-ask';
import { localStations } from './station-app';
import { isOwnPage, isSite, senderIsOwnPage, siteUrl } from './site-guard';
import { SERVER_API_URL } from './server-config';
import itemNames from '../../shared/data/item-names.json';
import { LOCAL3D_OFF, forSite, type Local3dState } from '../../shared/local3d';

const MODULE_NAME = 'Local3d';
/** What the builder leaves in its folder; "Delete" takes these and nothing else. */
const LEFT_BEHIND = ['stations', 'station-work', 'station-paint', 'models', 'built-from', 'built-from.json', 'deps.json', 'skeleton.json', 'queue.json', 'wishes.json', 'gear', 'pose', 'tex'];
/** Changes close together are told as one. */
const TELL_MS = 250;
/** The models' size is counted again at most this often. */
const SIZE_MS = 10_000;

const work = () => (!app.isPackaged && process.env.VOIDLOG_GEAR_WORK) || path.join(app.getPath('userData'), 'gear-local');
const archive = () => (!app.isPackaged && process.env.VOIDLOG_ARCHIVE) || gameArchive({ root: getGameRoot(), logPath: getCurrentLogPath(), exists: existsSync });
/** A development run may draw from a folder of built models, or build without a yes. */
const devFolder = () => (!app.isPackaged ? process.env.VOIDLOG_GEAR_DIR : undefined);
const forced = () => !!devFolder() || gearBuildOn(app.isPackaged, process.env);
/** There is no game on a Mac. */
const offered = () => process.platform !== 'darwin' || forced();
const isOn = () => forced() || (getLocal3dYes() && getLocal3dOn());

let builder: BuiltGearModels | null = null;
let folderModels: GearModels | null = null;
let why: BuildWait | null = null;
let stationsWaited = false;
let send: (channel: string, value: unknown) => void = () => {};
/** For the paired displays (display/index.ts), which are no window of ours: what is built, and what waits. */
let pendingGear: readonly string[] = [];
const gearListeners = new Set<() => void>();
const gearChanged = () => { for (const heard of gearListeners) heard(); };
export const local3dForDisplays = { on: () => isOn(), pending: () => pendingGear, onChange: (heard: () => void): void => void gearListeners.add(heard) };

/** 2D: no model is asked for, from anywhere. */
const NONE: GearModels = { set: async () => ({ items: {}, bodies: {} }), file: async () => null, tidy: async () => {} };

function freeDisk(): number {
  if (!app.isPackaged && process.env.VOIDLOG_GEAR_FREE_DISK) return Number(process.env.VOIDLOG_GEAR_FREE_DISK);
  try {
    // the models' folder may not be there yet: the app's data folder is on the same drive
    const s = statfsSync(existsSync(work()) ? work() : app.getPath('userData'));
    return s.bavail * s.bsize;
  } catch {
    return Infinity;
  }
}

async function folderSize(folder: string): Promise<number> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  let total = 0;
  for (const e of entries) {
    const file = path.join(folder, e.name);
    total += e.isDirectory() ? await folderSize(file) : ((await fs.stat(file).catch(() => null))?.size ?? 0);
  }
  return total;
}
let measured = { at: -Infinity, bytes: 0 };
async function space(): Promise<number> {
  if (Date.now() - measured.at > SIZE_MS) measured = { at: Date.now(), bytes: await folderSize(work()) };
  return measured.bytes;
}

export async function local3dState(): Promise<Local3dState> {
  if (!offered()) return LOCAL3D_OFF;
  const at = builder && (await builder.progress().catch(() => null));
  // the gear builder says nothing once its own list is done, while stations and Nyx I may still be waiting
  const stationWhy = await stations.waiting().catch(() => null);
  return {
    offered: true,
    yes: getLocal3dYes(),
    on: isOn(),
    found: !!devFolder() || !!archive(),
    why: isOn() ? (why ?? stationWhy ?? (stations.gaveUp() ? 'helper' : null)) : null,
    progress: at ? { done: at.done, total: at.total } : null,
    current: at?.current ? nameOfItem(at.current) : '',
    space: await space(),
    free: freeDisk(),
    drive: process.platform === 'win32' ? path.parse(work()).root.slice(0, 2) : '',
  };
}

let telling: ReturnType<typeof setTimeout> | undefined;
function changed(): void {
  telling ??= setTimeout(() => {
    telling = undefined;
    void local3dState().then((s) => {
      // the app's own pages get it whole, the website its part, anything else nothing
      for (const wc of webContents.getAllWebContents()) {
        if (wc.isDestroyed()) continue;
        const url = wc.getURL();
        if (isOwnPage(url)) wc.send('local3d:changed', s);
        else if (isSite(url)) wc.send('local3d:changed', forSite(s));
      }
    });
  }, TELL_MS);
}

const ownGear = () => Object.values(kitStore.kit.slots).flatMap((item) => (item?.cls ? [item.cls.toLowerCase()] : []));

/** What the build order goes by (build-wishes.ts); made on first use, when the app knows its folders. */
let wishes: ReturnType<typeof buildWishes> | null = null;
const wish = () =>
  (wishes ??= buildWishes({
    file: path.join(work(), 'wishes.json'),
    own: ownGear,
    where: () => whereNow(),
  }));

/** Where the player is and what they jump to; the telemetry module says it, which starts this one. */
let whereNow: () => { here: unknown; to: unknown } = () => ({ here: null, to: null });

const gearOrder = {
  version: () => wish().version(),
  rank: (classes: readonly string[]) => {
    const first = firstColours(classes);
    const situation = wish().situation();
    return ({ cls, key, otherBody }: { cls: string; key: string; otherBody: boolean }) => gearRank({ cls, key, otherBody, firstColour: first.has(cls) }, situation);
  },
};
const stationRank = (id: string) => {
  const place = getPlace(id);
  return place ? placeRank(id, place.system, wish().situation()) : planetRank(id, wish().situation());
};

function makeBuilder(): BuiltGearModels {
  const models = builtGearModels({
    models: path.join(work(), 'models'),
    // side by side: measured 156 s for 143 pieces one at a time, 58 s with four, no better with eight
    atOnce: 4,
    open: async (atOnce) => {
      const found = archive();
      if (!found) throw new Error('the game archive was not found');
      const { openBuilder } = await import('../../helper/local3d/bake/builder.mjs');
      return openBuilder(work(), {
        program: helperProgram({ packaged: app.isPackaged, resources: process.resourcesPath, appPath: app.getAppPath(), env: process.env }),
        archive: found,
        atOnce,
      });
    },
    gameRunning: buildWaits({ verdict: getGameDetection, check: diagnoseGame }),
    built: (classes) => {
      gearChanged();
      send('telemetry-page:gear-built', classes);
      for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && isSite(wc.getURL())) wc.send('local3d:built', classes);
    },
    pending: (keys) => {
      if (keys.join() !== pendingGear.join()) {
        pendingGear = [...keys];
        gearChanged();
      }
      send('telemetry-page:gear-pending', keys);
    },
    waiting: (reason) => {
      why = reason;
      send('telemetry-page:gear-waiting', reason);
    },
    changed,
    archive: async () => {
      const found = archive();
      const s = found ? await fs.stat(found).catch(() => null) : null;
      return s && { id: `${s.size}:${Math.round(s.mtimeMs)}`, writtenAt: s.mtimeMs };
    },
    // after the yes: every piece of gear, not only what a view shows (VOIDLOG_GEAR_ALL stands in for it in development)
    everything: getLocal3dYes() || process.env.VOIDLOG_GEAR_ALL === '1'
      ? {
          classes: async () => allGear(Object.keys(itemNames)),
          own: ownGear,
        }
      : undefined,
    order: gearOrder,
    stationRank: () => stations.rank(),
    // to see the waiting state: pretend this much memory is free
    freeBytes: () => Number(process.env.VOIDLOG_GEAR_FREE_BYTES || freemem()),
    freeDisk,
    warn: (m) => logger.warn(MODULE_NAME, m),
  });
  models.setOn(isOn());
  watchGame('gear-build');
  whenStopping(() => models.dispose());
  // the game poll starts it, and keeps it waiting while the game runs
  return models;
}

/** What the figure and the guns are drawn from. */
export function local3dGear(): GearModels {
  const folder = devFolder();
  if (folder) return (folderModels ??= localGearModels(folder));
  // off is off: nothing is served, and after "Delete" no page brings the builder back
  if (!offered() || !isOn()) return NONE;
  return (builder ??= makeBuilder());
}

/** Stations, built after own gear with the same yes and the same reasons to wait. */
const stations = localStations({
  tiles: path.join(app.getAppPath(), 'dist-electron', 'planet-tiles.mjs'),
  work,
  archive,
  program: () => helperProgram({ packaged: app.isPackaged, resources: process.resourcesPath, appPath: app.getAppPath(), env: process.env }),
  paintUrl: () => `${siteUrl()}/paint.json`,
  paintFolder: () => (!app.isPackaged ? process.env.VOIDLOG_STATION_PAINT : undefined),
  on: () => offered() && isOn(),
  everything: () => getLocal3dYes(),
  version: app.getVersion(),
  gear: () => builder,
  order: stationRank,
  situation: () => wish().situation(),
  gearWhy: () => why,
  gameRunning: () => buildWaitsNow(),
  freeDisk,
  changed: (state) => {
    for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && isSite(wc.getURL())) wc.send('local3d:station-changed', state);
  },
  stopped: () => changed(),
  warn: (m) => logger.warn(MODULE_NAME, m),
});
const buildWaitsNow = buildWaits({ verdict: getGameDetection, check: diagnoseGame });

/** The yes: kept, 3D on, and building starts at once. */
async function yes(): Promise<void> {
  setLocal3dYes(true);
  setLocal3dOn(true);
  // one made before the yes (development) knows nothing of the whole list
  await builder?.dispose();
  builder = null;
  local3dGear();
  gearChanged();
  changed();
}

function setOn(on: boolean): void {
  if (!getLocal3dYes()) return;
  setLocal3dOn(on);
  if (on) local3dGear();
  builder?.setOn(isOn());
  if (!isOn()) {
    why = null;
    void stations.stop();
  }
  gearChanged();
  changed();
}

/** Everything built goes and 3D is off; the yes stays. */
async function remove(): Promise<void> {
  setLocal3dOn(false);
  await builder?.dispose();
  await stations.stop();
  builder = null;
  why = null;
  pendingGear = [];
  gearChanged();
  for (const name of LEFT_BEHIND) await fs.rm(path.join(work(), name), { recursive: true, force: true }).catch(() => undefined);
  measured = { at: -Infinity, bytes: 0 };
  changed();
}

/** Our own pages, or the website itself at the top of its view. */
const mayUse = (e: IpcMainEvent | IpcMainInvokeEvent) => senderIsOwnPage(e) || (!!e.senderFrame && e.senderFrame.parent === null && isSite(e.senderFrame.url));

let registered = false;
/** `tell`: sends to the app's own pages that draw the figure. */
/** What the telemetry module can say for the build order; it starts this one. */
type Telemetry = {
  where: () => { here: unknown; to: unknown };
  /** The party's list, as the Party page reads it; who the log has in the party, and when that changes. */
  party: { read: () => Promise<{ status: number } | null>; members: () => string; changed: (fn: () => void) => void };
};

export function startLocal3d(tell: (channel: string, value: unknown) => void, telemetry?: Telemetry): void {
  send = tell;
  whereNow = telemetry?.where ?? whereNow;
  if (registered) return;
  registered = true;
  const pictures = gearPictures({ base: SERVER_API_URL, dir: path.join(app.getPath('userData'), 'gear-pictures'), warn: (m) => logger.warn(MODULE_NAME, m) });
  onGamePoll((running) => {
    // looked at while the game runs too: what is remembered then is what is built afterwards
    if (getLocal3dYes() && isOn()) wish().version();
    builder?.gameChanged(running);
    stations.tick();
    // the free space and the folder are not told by anything else, nor is a station that waits or carries on
    void stations.waiting().then((waiting) => {
      if (why || waiting || stationsWaited) changed();
      stationsWaited = !!waiting;
    }, () => undefined);
  });
  // party and others as the app's own pages and overlays are told of them
  onPageAnswer((route, data) => {
    if (getLocal3dYes() && isOn()) wish().answer(route, data);
  });
  if (telemetry) {
    const { read, members, changed: partyChanged } = telemetry.party;
    const look = partyReader({ on: () => getLocal3dYes() && isOn(), read, members });
    partyChanged(() => void look());
    onPageAnswer((route) => void (route === PARTY_BOARD && look.heard()));
    setTimeout(() => void look(), 15_000).unref?.();
    setInterval(() => void look(), 60_000).unref?.();
  }
  app.on('before-quit', () => void wishes?.flush());
  app.on('before-quit', () => void stopLocal3d());

  ipcMain.handle('local3d:state', async (e) => {
    if (senderIsOwnPage(e) || fromAsk(e)) return local3dState();
    return mayUse(e) ? forSite(await local3dState()) : null;
  });
  // for the website: what is built of these pieces, and one file of it; nothing while 3D is off
  ipcMain.handle('local3d:gear', (e, classes: unknown, body: unknown) => (mayUse(e) ? local3dGear().set(Array.isArray(classes) ? classes.slice(0, 64) : [], body) : null));
  ipcMain.handle('local3d:file', async (e, name: unknown) => (mayUse(e) ? ((await local3dGear().file(name)) ?? stations.file(name)) : null));
  ipcMain.handle('local3d:station', (e, id: unknown) => (mayUse(e) && typeof id === 'string' ? stations.station(id) : null));
  ipcMain.handle('local3d:picture', (e, cls: unknown) => (senderIsOwnPage(e) ? pictures.picture(cls) : null));
  ipcMain.handle('local3d:ask', (e) => {
    if (mayUse(e) && offered()) openAsk(e.sender);
  });
  ipcMain.handle('local3d:set-on', (e, on: unknown) => {
    if (mayUse(e)) setOn(on === true);
  });
  ipcMain.handle('local3d:pause', (e, paused: unknown) => (mayUse(e) ? (stations.pause(paused === true), builder?.pause(paused === true)) : undefined));
  ipcMain.handle('local3d:retry', (e) => {
    if (!senderIsOwnPage(e)) return;
    stations.retry();
    builder?.retry();
    changed();
  });
  ipcMain.handle('local3d:delete', (e) => (senderIsOwnPage(e) ? remove() : undefined));
  ipcMain.handle('local3d:choose-folder', async (e) => {
    if (!senderIsOwnPage(e)) return null;
    // loaded here: the telemetry module starts this one
    const chosen = await (await import('./telemetry/telemetry-ipc')).chooseGameRoot();
    changed();
    return chosen && { ok: chosen.ok };
  });
  registerAskIpc({ yes });

  // after a restart with 3D on, the rest goes on without any page being opened
  if (isOn() && !devFolder()) {
    local3dGear();
    stations.tick();
  }
}
