/**
 * In-game debug overlay.
 *
 * A separate transparent, frameless, non-focusable, click-through, always-on-top window anchored to
 * the bottom-right of the display. Nothing is injected into StarCitizen.exe (no hooking, no memory
 * access), so it is anti-cheat safe — but it is only visible when the game runs in Borderless or
 * Windowed mode, not exclusive Fullscreen.
 *
 * Off by default. When the setting is on: the shared game detector (game-detect.ts / game-state.ts) says
 * whether StarCitizen is running and the panel shows while it does (or always, with "always show"); the
 * hotkey (default Ctrl+Alt+O) hides/shows it. When the setting is off there is no hotkey grab and no polling.
 */
import { BrowserWindow, globalShortcut, screen } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getTelemetrySettings, getPartyOverlaySettings } from '../config-manager';
import { overlayArea, putAt } from '../overlay/overlay-area';
import { keep, retire } from '../overlay/overlay-close';
import { getOverlayState, getOverlayOwn } from './telemetry-manager';
import { pushDebugEvent } from './debug-bus';
import { checkSoon } from '../overlay/overlay-check';
import { watchGame, unwatchGame, isGameRunning, onGamePoll } from '../game-state';

const MODULE_NAME = 'Overlay';
const WIDTH = 460;
const HEIGHT = 820;
const MARGIN = 12;
/** Text to glance at: twice a second is enough, each update redraws the panel over the game. */
const PUSH_MS = 500;

let overlay: BrowserWindow | null = null;
let pushTimer: NodeJS.Timeout | null = null;
let pollRegistered = false;
let registeredHotkey: string | null = null;
/** Runtime hide via hotkey (not persisted). */
let hiddenByHotkey = false;
let displayListener = false;

const thisDir = path.dirname(fileURLToPath(import.meta.url));

// Re-exported so the party overlay (and anything else) keeps importing them from here.
export { isGameRunning, onGamePoll };

/** Poll the game process while either overlay is enabled. */
function pollWanted(): boolean {
  const party = getPartyOverlaySettings();
  return getTelemetrySettings().overlayEnabled || party.partyOverlayEnabled || party.partyOverlayPartyEnabled;
}

function overlayBounds() {
  // the game's picture, or the whole screen (not the work area): the game covers the taskbar in borderless mode
  const b = overlayArea(getPartyOverlaySettings().partyOverlayDisplayId);
  const height = Math.min(HEIGHT, b.height - MARGIN * 2);
  return { x: b.x + b.width - WIDTH - MARGIN, y: b.y + b.height - height - MARGIN, width: WIDTH, height };
}

function createOverlay(): BrowserWindow {
  const win = new BrowserWindow({
    ...overlayBounds(),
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
    title: 'VOIDLOG.GG Overlay',
    webPreferences: {
      preload: getPreloadPath('overlay-preload.mjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true, // the built preload is CommonJS: unsandboxed, Electron loads an .mjs as a module and it fails
      backgroundThrottling: false,
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: false });
  win.setContentProtection(false);

  const devServerUrl = process.env['VITE_DEV_SERVER_URL'];
  const load = devServerUrl ? win.loadURL(`${devServerUrl}/overlay.html`) : win.loadFile(path.join(thisDir, '..', 'dist', 'overlay.html'));
  load.catch((err) => logger.error(MODULE_NAME, `Failed to load overlay.html: ${err}`));
  win.on('closed', () => {
    if (overlay !== win) return;
    overlay = null;
    stopPush();
  });
  return win;
}

function startPush(): void {
  if (pushTimer) return;
  pushTimer = setInterval(() => {
    if (!overlay || overlay.isDestroyed() || !overlay.isVisible()) return;
    try {
      const effects = getPartyOverlaySettings().partyOverlayEffects;
      overlay.webContents.send('overlay-state', { ...getOverlayState(), own: effects === 'off' ? null : getOverlayOwn(), effects, gameRunning: isGameRunning(), hotkey: registeredHotkey });
    } catch (err) {
      logger.debug(MODULE_NAME, `overlay push failed: ${err}`);
    }
  }, PUSH_MS);
}

function stopPush(): void {
  if (pushTimer) clearInterval(pushTimer);
  pushTimer = null;
}

/** Show/hide according to settings + game state. */
/** Where the event overlay stands while it shows (bottom right). */
export function getOverlayBounds(): Electron.Rectangle | null {
  return overlay && !overlay.isDestroyed() && overlay.isVisible() ? overlay.getBounds() : null;
}

export function refreshOverlay(): void {
  const s = getTelemetrySettings();
  const shouldShow = s.overlayEnabled && !hiddenByHotkey && (isGameRunning() || s.overlayAlwaysShow);
  if (shouldShow) {
    if (!overlay || overlay.isDestroyed()) overlay = createOverlay();
    keep(overlay);
    putAt(overlay, overlayBounds());
    if (!overlay.isVisible()) {
      overlay.showInactive();
      overlay.setAlwaysOnTop(true, 'screen-saver');
      checkSoon(() => overlay, 'Debug overlay');
    }
    startPush();
  } else if (overlay && !overlay.isDestroyed()) {
    if (!s.overlayEnabled || hiddenByHotkey) {
      if (overlay.isVisible()) overlay.webContents.send('overlay-state', null);
      retire(overlay); // switched off: no hidden window stays behind
      stopPush();
    } else if (overlay.isVisible()) {
      overlay.webContents.send('overlay-state', null); // shown again later: first values, nothing to announce
      overlay.hide();
      stopPush();
    }
  }
}

/** Hotkey / IPC: hide or show the overlay while the feature is enabled. Returns visible-intent. */
export function toggleOverlay(): boolean {
  if (!getTelemetrySettings().overlayEnabled) return false;
  hiddenByHotkey = !hiddenByHotkey;
  pushDebugEvent({ source: 'system', type: 'overlay', summary: `Overlay ${hiddenByHotkey ? 'hidden' : 'shown'}` });
  refreshOverlay();
  return !hiddenByHotkey;
}

export function registerOverlayHotkey(): void {
  const key = getTelemetrySettings().overlayHotkey;
  if (registeredHotkey) {
    globalShortcut.unregister(registeredHotkey);
    registeredHotkey = null;
  }
  if (!key) return;
  try {
    if (globalShortcut.register(key, () => toggleOverlay())) {
      registeredHotkey = key;
      logger.info(MODULE_NAME, `Overlay hotkey registered: ${key}`);
    } else {
      logger.warn(MODULE_NAME, `Overlay hotkey ${key} is in use by another app`);
    }
  } catch (err) {
    logger.warn(MODULE_NAME, `Invalid overlay hotkey ${key}: ${err}`);
  }
}

/** Apply the overlay setting: start/stop process polling and the hotkey. Safe to call repeatedly. */
export function syncOverlayFeature(): void {
  const s = getTelemetrySettings();
  if (s.overlayEnabled) {
    if (registeredHotkey !== s.overlayHotkey) registerOverlayHotkey();
  } else {
    if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
    registeredHotkey = null;
    hiddenByHotkey = false;
  }
  if (!pollRegistered) {
    pollRegistered = true;
    onGamePoll(() => refreshOverlay()); // the shared detector ticks every 5 s while someone watches
  }
  if (pollWanted()) watchGame('overlay');
  else unwatchGame('overlay');
  refreshOverlay();
}

export function initOverlay(): void {
  syncOverlayFeature();
  if (!displayListener) {
    displayListener = true;
    screen.on('display-metrics-changed', () => overlay && !overlay.isDestroyed() && overlay.setBounds(overlayBounds()));
  }
}

export function destroyOverlay(): void {
  unwatchGame('overlay');
  stopPush();
  if (registeredHotkey) globalShortcut.unregister(registeredHotkey);
  registeredHotkey = null;
  if (overlay && !overlay.isDestroyed()) overlay.destroy();
  overlay = null;
}
