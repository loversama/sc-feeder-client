/** Wires the position to the app: clipboard, game detection, telemetry, and the automatic /showlocation (Windows). */
import { clipboard, ipcMain, BrowserWindow } from 'electron';
import { getLocationNotice, getTelemetrySettings, setLocationNotice, setTelemetrySettings } from '../config-manager';
import { isGameRunning, watchGame, unwatchGame } from '../game-state';
import { getTelemetryService, sharesPosition } from '../telemetry/telemetry-manager';
import type { LivePosition } from '../../../shared/location/carry';
import type { Situation } from '../../../shared/location/ask';
import { LocationService } from './location-service';
import { AutoAsk, type AutoDeps, type Saved } from './auto-ask';
import { motionOf } from './motion';
import { initRoute, stopRoute } from './route-manager';
import { isGameWindow, winKeys, type WinKeys } from './win-keys';
import { PositionSender, type Source } from './position-sender';
import { sendTelemetry } from '../server-connection';
import { getActiveChannelName } from '../channel-manager';
import * as logger from '../logger';

const MODULE_NAME = 'ShowLocation';

/** How often the player's keys are looked at. */
const AUTO_TICK_MS = 50;
const FIGHT = new Set(['vehicle_damaged', 'shields_down', 'countermeasure_used', 'player_downed', 'low_health']);
/** Only text is put back for certain. With anything else on the clipboard (a picture, files), nothing is typed. */
const RESTORABLE = new Set(['text/plain', 'text/html', 'text/rtf']);

const streaming = () => getTelemetryService()?.status === 'streaming';
const snapshot = (now: number) => getTelemetryService()?.local.snapshot(now);
const motion = (now: number) => {
  const s = getTelemetryService();
  return s ? motionOf(s.state, now, snapshot(now)?.trip?.stage === 'travelling') : null;
};

const service = new LocationService({
  readClipboard: () => clipboard.readText(),
  clipboardSeq: () => winKeys()?.clipboardSeq() ?? null,
  enabled: () => getTelemetrySettings().locationFromClipboard,
  onRead: () => auto?.playerRead(),
  gameRunning: isGameRunning,
  streaming,
  motion,
  system: (now) => {
    const id = snapshot(now)?.where?.path[0]?.id?.toLowerCase() ?? '';
    return ['stanton', 'pyro', 'nyx'].find((n) => id.includes(n)) ?? null;
  },
});

let auto: AutoAsk | null = null;
let autoTimer: NodeJS.Timeout | null = null;
let autoStatus = '';
let lastFightAt: number | null = null;
let standingSince: number | null = null;
let arrivedAt: number | null = null;
let jumping = false;
let keyDown = false;

/** What the need for a new reading is worked out from. */
function situation(now: number): ReturnType<AutoDeps['situation']> {
  const m = motion(now);
  const liveSince = service.liveSince;
  if (!m || liveSince === null) return null;
  const carry = service.carried;
  const position = carry && !carry.ended ? { error: carry.error, height: carry.height } : null;
  const kind: Situation = m.quantum ? 'quantum' : !m.aboard ? 'foot' : m.landed || (m.speed ?? 0) < 1 ? 'standing' : carry?.bodyId && m.heading !== null ? 'flying' : !carry && m.heading !== null ? 'flying' : 'space';
  if (jumping && !m.quantum) arrivedAt = now;
  jumping = m.quantum;
  standingSince = kind === 'standing' ? (standingSince ?? now) : null;
  return {
    gapS: getTelemetrySettings().locationAskGap,
    liveSince,
    fixAt: carry?.fixAt ?? null,
    position,
    situation: kind,
    standingSince,
    arrivedAt,
    // stations and cities are armistice zones; this stays on this PC
    inTown: snapshot(now)?.where?.armistice === true,
  };
}

function moment(now: number): ReturnType<AutoDeps['moment']> {
  const s = getTelemetryService();
  const snap = snapshot(now);
  const foot = s?.state.self(now).foot;
  const vehicle = (s?.state.section('vehicle', now)?.state ?? {}) as { flight?: { state?: { gear?: unknown; is_landed?: unknown } } };
  const flight = vehicle.flight?.state;
  const landed = flight?.is_landed === true || flight?.is_landed === 'true';
  return {
    menu: snap?.game?.menu === true || (!!snap?.game?.stage && snap.game.stage !== 'In game'),
    down: !!(foot?.downed || foot?.dead),
    lastFightAt,
    landing: !landed && String(flight?.gear ?? '').endsWith('DEPLOYED'),
    jumping: snap?.trip?.stage === 'travelling' || snap?.quantum?.phase === 'aligning',
  };
}

function saveClipboard(win: WinKeys): Saved | null {
  const formats = clipboard.availableFormats();
  if (formats.some((f) => !RESTORABLE.has(f)) || (!formats.length && win.clipboardFormats() > 0)) return null;
  // held in memory for this moment only
  const data: Electron.Data = {};
  if (formats.includes('text/plain')) data.text = clipboard.readText();
  if (formats.includes('text/html')) data.html = clipboard.readHTML();
  if (formats.includes('text/rtf')) data.rtf = clipboard.readRTF();
  return { restore: () => (formats.length ? clipboard.write(data) : clipboard.clear()) };
}

function autoAsk(win: WinKeys): AutoAsk {
  return new AutoAsk({
    keys: {
      send: win.send,
      pasteScan: win.pasteScan,
      down: win.down,
      anyHeld: () => win.anyHeld(),
      capsLock: win.capsLock,
      clipboardSeq: win.clipboardSeq,
      writeClipboard: (text) => clipboard.writeText(text),
      gameInFront: () => isGameWindow(win.foreground()),
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    },
    now: Date.now,
    on: () => {
      const s = getTelemetrySettings();
      return s.locationAutoAsk && s.locationFromClipboard;
    },
    noticeShown: () => getLocationNotice().shown,
    gameRunning: isGameRunning,
    situation,
    moment,
    readClipboard: () => clipboard.readText(),
    saveClipboard: () => saveClipboard(win),
    take: (p, at) => service.take(p, at),
    ignoreClipboard: () => service.ignoreClipboard(),
    status: (text) => (autoStatus = text),
    log: (line) => logger.info(MODULE_NAME, line),
  });
}

const sender = new PositionSender((position, onRefused) => sendTelemetry({ kind: 'position', position }, getActiveChannelName(), onRefused));
let sendTimer: NodeJS.Timeout | null = null;

function source(): Source {
  const position = service.position();
  const carry = service.carried;
  if (!position || !carry) return null;
  const m = motion(Date.now());
  return { position, point: carry.point, heading: m?.heading ?? null, speed: m?.speed ?? null, aboard: !!m?.aboard };
}

/** The one-time lines, until answered: about the automatic part where it exists and is on, and about the more exact sharing. */
function notice(): { auto: boolean; sharing: boolean } | null {
  if (getLocationNotice().done) return null;
  const n = { auto: !!winKeys() && getTelemetrySettings().locationAutoAsk, sharing: sharesPosition() };
  return n.auto || n.sharing ? n : null;
}

function registerIpc(): void {
  ipcMain.handle('location:auto', () => ({ available: !!winKeys(), notice: notice(), status: autoStatus }));
  // Only counts when the window asking is really on screen.
  ipcMain.handle('location:notice-seen', (e) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (notice()?.auto && w?.isVisible() && !w.isMinimized()) setLocationNotice({ shown: true });
    return getLocationNotice().shown;
  });
  ipcMain.handle('location:notice-answer', (_e, answer: unknown) => {
    if (answer === 'off') setTelemetrySettings({ locationAutoAsk: false });
    setLocationNotice({ done: true });
    return true;
  });
}

export function initLocation(): void {
  registerIpc();
  getTelemetryService()?.on('status', (status: string) => {
    if (status === 'streaming') watchGame('location');
    else unwatchGame('location');
  });
  getTelemetryService()?.on('event', (e: { type: string }) => {
    if (FIGHT.has(e.type)) lastFightAt = Date.now();
  });
  service.start();
  initRoute(winKeys());
  // the same switches as the map's place and jumps; who sees it is the server's rules
  sendTimer = setInterval(() => sender.tick(source(), streaming() && sharesPosition(), Date.now()), 500);
  const win = winKeys();
  if (!win) return;
  auto = autoAsk(win);
  autoTimer = setInterval(() => {
    const vk = getTelemetrySettings().locationAskKey;
    const down = !!vk && win.down(vk);
    if (down && !keyDown && isGameWindow(win.foreground())) auto?.askOnce();
    keyDown = down;
    void auto?.tick().catch(() => undefined);
  }, AUTO_TICK_MS);
}

export function stopLocation(): void {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
  auto = null;
  if (sendTimer) clearInterval(sendTimer);
  sendTimer = null;
  sender.tick(null, false, Date.now());
  stopRoute();
  service.stop();
  unwatchGame('location');
}

/** The carried reading behind it (for the point in open space). */
export const getCarried = () => service.carried;

/** The player's own position now; null when there is nothing honest to say. */
export const getLivePosition = (): LivePosition | null => service.position();
