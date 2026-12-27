/**
 * The compass at the top of the game: a transparent, click-through window like the party overlay. Shown while the
 * game is in front, the switch is on and telemetry is live: a strip near a planet or moon, else a short list of the
 * people whose position is known.
 */
import { app, BrowserWindow, screen } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getPartyOverlaySettings, getTelemetrySettings } from '../config-manager';
import { isGameRunning } from '../game-state';
import { pickDisplay } from '../overlay/party-overlay-settings';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { STRIP_PX, type CompassState } from '../../../shared/location/compass';
import { Calm, compassMay, compassState, peopleOf, TrustedHeading, type OtherPosition, type RosterSource } from './compass-state';
import { isGameWindow, winKeys } from './win-keys';
import { getPartyOverlayFeed } from '../overlay/party-overlay-window';
import type { OverlayRoster } from '../../../shared/overlay/overlay-resolve';
import { getCarried, getLivePosition } from './location-manager';
import { motionOf } from './motion';
import { getRouteView } from './route-manager';
import { boxState } from '../../../shared/location/route-words';
import { keyName } from '../../../shared/location/keys';

const MODULE_NAME = 'Compass';
const WIDTH = STRIP_PX;
const HEIGHT = 116;
/** The list: six rows and the count of the rest; with a route it stands under the box. */
const LIST_HEIGHT = 144;
const LIST_UNDER = 68;
/** With the step box under it. */
const ROUTE_HEIGHT = 126;
/** The box's way out; the window is not hidden before it is done. */
const GOING_MS = 450;
const TICK_MS = 100;

let win: BrowserWindow | null = null;
let timer: NodeJS.Timeout | null = null;
let last = '';
let routed = false;
/** The list is up (the window is taller then). */
let listed = false;
const calm = new Calm();
const trusted = new TrustedHeading();
let hideAt = 0;
/** When each roster was first seen here, to know how old its positions are. */
const seen = new WeakMap<OverlayRoster, number>();

/** The party's and, when switched on, the orgs' positions, from the rosters the party overlay already receives. */
function people(now: number): OtherPosition[] {
  const state = getPartyOverlayFeed()?.current;
  if (!state) return [];
  const sources = [
    ...(state.partySection ? [{ ...state.partySection, kind: 'party' as const }] : []),
    ...(getTelemetrySettings().compassOrg ? state.sections.map((x) => ({ ...x, kind: 'org' as const })) : []),
  ].map((x): RosterSource => {
    if (x.roster && !seen.has(x.roster)) seen.set(x.roster, now);
    return { kind: x.kind, roster: x.roster, selfId: x.selfId, vids: x.vids, receivedAt: x.roster ? seen.get(x.roster)! : now };
  });
  return peopleOf(sources, now);
}

/** Is the game the window in front? Only Windows can say; the testing switch shows without it. */
function inFront(): boolean {
  const win = winKeys();
  return !win || getTelemetrySettings().overlayAlwaysShow || isGameWindow(win.foreground());
}

function display() {
  return pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), getPartyOverlaySettings().partyOverlayDisplayId).bounds;
}

/** Bigger screens get a bigger compass: 1 up to 1080 lines, 1.2 at 1440, 1.5 at most. */
const zoom = () => Math.round(Math.min(1.5, Math.max(1, 1 + (display().height / 1080 - 1) * 0.6)) * 20) / 20;

function bounds() {
  const d = display();
  const z = zoom();
  const width = Math.round(WIDTH * z);
  const height = listed ? (routed ? LIST_UNDER + LIST_HEIGHT : LIST_HEIGHT) : routed ? ROUTE_HEIGHT : HEIGHT;
  return { x: d.x + Math.round((d.width - width) / 2), y: d.y + 6, width, height: Math.round(height * z) };
}

/** The game's "no reading" is FLT_MAX. */
function radarAltitude(vehicle: unknown): number | null {
  const v = (vehicle as { flight?: { instruments?: { radar_altitude?: unknown } } } | undefined)?.flight?.instruments?.radar_altitude;
  const n = typeof v === 'number' || typeof v === 'string' ? Number(v) : NaN;
  return Math.abs(n) < 1e9 ? n : null;
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    ...bounds(),
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    title: 'VOIDLOG.GG Compass',
    webPreferences: {
      preload: getPreloadPath('compass-preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  w.setAlwaysOnTop(true, 'screen-saver');
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  w.setIgnoreMouseEvents(true, { forward: false });
  const dev = process.env['VITE_DEV_SERVER_URL'];
  const load = dev ? w.loadURL(`${dev}/compass.html`) : w.loadFile(path.join(app.getAppPath(), 'dist', 'compass.html'));
  load.catch((err) => logger.error(MODULE_NAME, `Failed to load compass.html: ${err}`));
  w.webContents.on('did-finish-load', () => (last = ''));
  w.on('closed', () => (win = null));
  return w;
}

function tick(): void {
  const on = getTelemetrySettings().compassOverlay;
  const running = isGameRunning();
  const view = running ? getRouteView() : null;
  // a route keeps its box also with the compass switched off
  if (!on && !view && !routed) {
    if (win && !win.isDestroyed()) win.destroy(); // switched off: no hidden window stays behind
    win = null;
    return;
  }
  const s = getTelemetryService();
  const now = Date.now();
  const streaming = !!s && s.status === 'streaming' && running;
  const motion = streaming ? motionOf(s.state, now, false) : null;
  const radar = streaming ? radarAltitude(s.state.section('vehicle', now)?.state) : null;
  const heading = trusted.next(motion?.heading ?? null, motion?.altitude != null || radar !== null, now);
  let compass: CompassState | null = null;
  if (on && streaming) {
    const snap = s.local.snapshot(now);
    const may = compassMay({ streaming, inFront: inFront(), stage: snap?.game?.stage ?? null, menu: snap?.game?.menu === true, dead: !!s.state.self(now).foot?.dead, jumping: snap?.trip?.stage === 'travelling' || !!motion?.quantum });
    const state = may ? compassState(heading, getLivePosition(), getCarried()?.point ?? null, people(now), now) : null;
    compass = state && calm.next(state, now);
  }
  const route = view ? boxState(view, heading, keyName(getTelemetrySettings().routeNextKey)) : null;
  if (!route && routed) {
    routed = false;
    // the game is gone: no show of leaving, just gone
    hideAt = running ? now + GOING_MS : 0;
  }
  if (!compass && !route && now >= hideAt) {
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    return;
  }
  const list = !!compass && compass.heading === null;
  const resize = (!!route && !routed) || list !== listed;
  if (route) routed = true;
  listed = list;
  if (!win || win.isDestroyed()) {
    win = createWindow();
    last = '';
  }
  if (!win.isVisible()) {
    win.setBounds(bounds());
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    last = '';
  } else if (resize) win.setBounds(bounds());
  // the page scales itself: a window's zoom factor would carry over to every other window of the app
  const message = { compass, route, less: getPartyOverlaySettings().partyOverlayEffects !== 'on', zoom: zoom() };
  const json = JSON.stringify(message);
  if (json === last || win.webContents.isLoading()) return;
  last = json;
  win.webContents.send('compass-state', message);
}

export function initCompass(): void {
  timer ??= setInterval(tick, TICK_MS);
  // the tick would open a new window while the app is closing its windows, and the app would never quit
  app.on('before-quit', destroyCompass);
}

export function destroyCompass(): void {
  if (timer) clearInterval(timer);
  timer = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}
