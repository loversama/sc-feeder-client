/**
 * The compass strip at the top of the game: a transparent, click-through window like the party overlay. Shown while
 * the game runs, the switch is on and telemetry gives a heading (that is: aboard, near a planet or moon).
 */
import { app, BrowserWindow, screen } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getPartyOverlaySettings, getTelemetrySettings } from '../config-manager';
import { isGameRunning } from '../game-state';
import { pickDisplay } from '../overlay/party-overlay-settings';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { STRIP_PX } from '../../../shared/location/compass';
import { compassState, positionsOf, type OtherPosition } from './compass-state';
import { getPartyOverlayFeed } from '../overlay/party-overlay-window';
import type { OverlayRoster } from '../../../shared/overlay/overlay-resolve';
import { getLivePosition } from './location-manager';
import { motionOf } from './motion';

const MODULE_NAME = 'Compass';
const WIDTH = STRIP_PX;
const HEIGHT = 95;
const TICK_MS = 100;

let win: BrowserWindow | null = null;
let timer: NodeJS.Timeout | null = null;
let last = '';
/** When each roster was first seen here, to know how old its positions are. */
const seen = new WeakMap<OverlayRoster, number>();

/** The party members' positions, from the roster the party overlay already receives (none while that is off). */
function partyPositions(now: number): OtherPosition[] {
  const section = getPartyOverlayFeed()?.current.partySection;
  const roster = section?.roster;
  if (!roster) return [];
  if (!seen.has(roster)) seen.set(roster, now);
  return positionsOf(roster, section.selfId, seen.get(roster)!, now);
}

function bounds() {
  const s = getPartyOverlaySettings();
  const d = pickDisplay(screen.getAllDisplays(), screen.getPrimaryDisplay(), s.partyOverlayDisplayId).bounds;
  return { x: d.x + Math.round((d.width - WIDTH) / 2), y: d.y + 6, width: WIDTH, height: HEIGHT };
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
  if (!on) {
    if (win && !win.isDestroyed()) win.destroy(); // switched off: no hidden window stays behind
    win = null;
    return;
  }
  const s = getTelemetryService();
  const now = Date.now();
  const others = partyPositions(now);
  const heading = s && s.status === 'streaming' && isGameRunning() ? (motionOf(s.state, now, false)?.heading ?? null) : null;
  const state = heading === null ? null : compassState(heading, getLivePosition(), others);
  if (!state) {
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    return;
  }
  if (!win || win.isDestroyed()) {
    win = createWindow();
    last = '';
  }
  if (!win.isVisible()) {
    win.setBounds(bounds());
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    last = '';
  }
  const json = JSON.stringify(state);
  if (json === last || win.webContents.isLoading()) return;
  last = json;
  win.webContents.send('compass-state', state);
}

export function initCompass(): void {
  timer ??= setInterval(tick, TICK_MS);
}

export function destroyCompass(): void {
  if (timer) clearInterval(timer);
  timer = null;
  if (win && !win.isDestroyed()) win.destroy();
  win = null;
}
