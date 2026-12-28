/**
 * Electron wiring for the optional body-cam feature (core logic + privacy rules: bodycam.ts).
 *
 * Settings live in the existing electron-store under bodycam* keys (defaults applied here, so the
 * schema in config-manager.ts is untouched). OFF by default.
 */
import { app, desktopCapturer, ipcMain, nativeImage, session, BrowserWindow, Notification, type IpcMainInvokeEvent } from 'electron';
import path from 'node:path';
import * as logger from './logger';
import { store } from './config-manager';
import { getServerLink } from './server-connection';
import { getSettingsWindow, createSettingsWindow } from './window-manager';
import { setBodycamTrayState } from './tray-manager';
import { makeProcessChecker, checkGameWindowForPlatform, hwndFromSourceId, linuxWindowCheckBlocker } from './bodycam-window';
import { CaptureGate, listsWithoutPictures } from './capture-gate';
import { HeldCapture, knownReason } from './held-capture';
import { windowFacts } from './window-facts';
import { startScript, drawScript, cornerScript } from './capture-page';
import { BodycamSync, partyAnswer, takesAway, type SyncAck } from './bodycam-sync';
import { LiveSharer, type LiveParams, type LiveStatus } from './bodycam-live';
import { getAuthStatus, getPersistedClientId, onAuthChange } from './auth-manager';
import type { DetectStep } from './game-detect';
import { watchGame, unwatchGame, onGamePoll, isGameRunning, gameStatusMessage, gameDetectionSummary, diagnoseGame } from './game-state';
import {
  BodycamSharer,
  BODYCAM_DEFAULT_INTERVAL_S,
  BODYCAM_DEFAULT_TITLE_PATTERN,
  BODYCAM_THUMB,
  clampInterval,
  VERIFY_FAILED_MESSAGE,
  isBlankBitmap,
  makeTitleMatcher,
  matchingWindows,
  type BodycamStatus,
  type CamSource,
} from './bodycam';

const MODULE_NAME = 'Bodycam';

/** What the renderer may read/write. The window-title matcher is deliberately NOT here. */
/** `party` / `partyLive`: the player's party may see the pictures / open the live view. Absent: never chosen here. */
export type BodycamSettings = { enabled: boolean; intervalSec: number; orgs: string[]; allowLive: boolean; party?: boolean; partyLive?: boolean };
type InternalSettings = BodycamSettings & { titlePattern: string };

/** Main-process-only debugging override for the window-title matcher (never a user setting). */
function titlePattern(): string {
  const env = process.env.VOIDLOG_BODYCAM_TITLE;
  return typeof env === 'string' && env.trim() ? env.slice(0, 200) : BODYCAM_DEFAULT_TITLE_PATTERN;
}

export function getBodycamSettings(): InternalSettings {
  const s = store as any;
  const orgs = s.get('bodycamOrgs');
  return {
    enabled: s.get('bodycamEnabled') === true,
    allowLive: s.get('bodycamAllowLive') === true,
    intervalSec: clampInterval(s.get('bodycamIntervalSec') ?? BODYCAM_DEFAULT_INTERVAL_S),
    orgs: Array.isArray(orgs) ? orgs.filter((t: unknown): t is string => typeof t === 'string').map((t) => t.toUpperCase()) : [],
    titlePattern: titlePattern(),
    party: stored(s.get('bodycamParty')),
    partyLive: stored(s.get('bodycamPartyLive')),
  };
}
const stored = (v: unknown): boolean | undefined => (typeof v === 'boolean' ? v : undefined);
/** Pictures go to somebody. */
const audience = (s: BodycamSettings) => s.orgs.length > 0 || s.party === true;
const liveAllowed = (s: BodycamSettings) => (s.allowLive && s.orgs.length > 0) || (s.party === true && s.partyLive === true);
/** Who sees them, for the tray and notices. */
const audienceText = (s: BodycamSettings) => [...s.orgs, ...(s.party ? ['your party'] : [])].join(', ');

function publicSettings(): BodycamSettings {
  const { enabled, intervalSec, orgs, allowLive, party, partyLive } = getBodycamSettings();
  return { enabled, intervalSec, orgs, allowLive, party, partyLive };
}

function saveBodycamSettings(patch: Partial<BodycamSettings>): BodycamSettings {
  const s = store as any;
  if (typeof patch.enabled === 'boolean') s.set('bodycamEnabled', patch.enabled);
  if (typeof patch.allowLive === 'boolean') s.set('bodycamAllowLive', patch.allowLive);
  if (typeof patch.party === 'boolean') s.set('bodycamParty', patch.party);
  if (typeof patch.partyLive === 'boolean') s.set('bodycamPartyLive', patch.partyLive);
  if (patch.intervalSec !== undefined) s.set('bodycamIntervalSec', clampInterval(patch.intervalSec));
  if (Array.isArray(patch.orgs)) s.set('bodycamOrgs', [...new Set(patch.orgs.filter((t) => typeof t === 'string').map((t) => t.trim().toUpperCase()).filter(Boolean))].slice(0, 20));
  return publicSettings();
}

let sharer: BodycamSharer | null = null;
let live: LiveSharer | null = null;
let liveStatus: LiveStatus = { state: 'idle', viewers: 0, framesSent: 0 };
/** 'yes' / 'no' / 'unknown' (the check could not run). Cached 3 s; pass { fresh: true } to bypass. */
const isGameWindow = makeProcessChecker((hwnd) => checkGameWindowForPlatform(hwnd));

/** The only place in the app that lists windows. */
const gate = new CaptureGate<{ types: ['window']; thumbnailSize: { width: number; height: number }; fetchWindowIcons: false }, CamSource>({
  platform: process.platform,
  env: process.env,
  argv: process.argv,
  getSources: async (opts) => (await desktopCapturer.getSources(opts)) as unknown as CamSource[],
  log: (msg) => logger.warn(MODULE_NAME, msg),
});

// ---- live capture adapter -------------------------------------------------------------------
// Windows: ONE kept stream for pictures and live view (held-capture.ts says why); never window pictures from the list.
// Elsewhere: ONE window captured through getUserMedia(chromeMediaSourceId) in a hidden, sandboxed
// window (efficient, touches only that window). Fallback: ~1 fps thumbnails of that exact source id.
let capWin: BrowserWindow | null = null;
let capMode: 'media' | 'thumb' | null = null;
let capSourceId: string | null = null;
let lastThumbAt = 0;

/** Why nothing may be captured: this system cannot, or the kept stream has given up. */
const blocked = () => gate.unavailable() ?? kept.blocked;

/** THE verified game window or null: exact title, exactly one match, owned by StarCitizen.exe. */
export async function findGameWindow(): Promise<{ sourceId: string } | null> {
  const sources = await gate.sources({ types: ['window'], thumbnailSize: { width: 16, height: 9 }, fetchWindowIcons: false });
  const matches = matchingWindows(sources, makeTitleMatcher(getBodycamSettings().titlePattern));
  if (matches.length !== 1 || (!listsWithoutPictures(process.platform) && matches[0].thumbnail.isEmpty())) return null;
  const hwnd = hwndFromSourceId(matches[0].id);
  if (!hwnd || (await isGameWindow(hwnd)) !== 'yes') return null;
  return { sourceId: matches[0].id };
}

/** A hung or crashed capture renderer must not wedge the live loop: every executeJavaScript call is bounded. */
export const CAPTURE_JS_TIMEOUT_MS = 3000;
function withTimeout<T>(p: Promise<T>, ms: number, what: string): Promise<T> {
  let t: NodeJS.Timeout;
  return Promise.race([p, new Promise<never>((_, rej) => (t = setTimeout(() => rej(new Error(`${what} timed out after ${ms} ms`)), ms)))]).finally(() => clearTimeout(t));
}

/** The opened window still exists and is not minimised (a minimised / closed window has no thumbnail or is not listed). */
async function windowAlive(sourceId: string): Promise<boolean> {
  const sources = await gate.sources({ types: ['window'], thumbnailSize: { width: 16, height: 9 }, fetchWindowIcons: false });
  const s = sources.find((x) => x.id === sourceId);
  // Windows: no pictures in the list, and minimised windows are not in it at all
  return !!s && (listsWithoutPictures(process.platform) || !s.thumbnail.isEmpty());
}

function destroyCaptureWindow(): void {
  if (capWin && !capWin.isDestroyed()) capWin.destroy(); // destroying the window ends the media stream
  capWin = null;
}

function closeCapture(): void {
  capMode = null;
  capSourceId = null;
  // Windows: the live view ending does not end the stream, the next picture or viewer uses it (opening one costs memory)
  if (!listsWithoutPictures(process.platform)) destroyCaptureWindow();
}

/** Windows: the one kept stream. A slow start counts as a failure and costs memory too, so it gets more time. */
const KEPT_OPEN_TIMEOUT_MS = 10_000;
/** Frames a second: one is enough for the pictures; more only while somebody watches the live view. */
const STILL_FPS = 1;
const LIVE_STREAM_FPS = 5;
/** Changing the rate means a new stream (memory), so the faster one is kept this long after the last viewer. */
const FAST_KEEP_MS = 5 * 60_000;
let watchedAt = 0;
/** The kept stream is one window at one rate. */
const keyFor = (sourceId: string) => `${sourceId}|${Date.now() - watchedAt < FAST_KEEP_MS ? LIVE_STREAM_FPS : STILL_FPS}`;
const kept = new HeldCapture({
  open: (key) => {
    const [sourceId, fps] = key.split('|');
    return openStream(sourceId, { width: BODYCAM_THUMB.width, height: BODYCAM_THUMB.height }, Number(fps), KEPT_OPEN_TIMEOUT_MS, true);
  },
  close: destroyCaptureWindow,
  reason: (why, key) => knownReason(why, windowFacts(Number(hwndFromSourceId(key.split('|')[0]) || 0))),
  opening: (n) => logger.info(MODULE_NAME, `Opening the capture stream (number ${n} since the app started)`),
  failed: (why, ms) => logger.warn(MODULE_NAME, `Capture stream failed: ${why}; next try in ${Math.round(ms / 1000)} s`),
});
let keptFailures = 0;
/** A stream that stopped answering this often in a row is opened anew. */
const KEPT_MAX_FAILURES = 3;

/** The hidden window with the stream of ONE window, which must be the verified game window. Throws when it cannot. */
async function openStream(sourceId: string, size: { width: number; height: number }, fps: number, timeoutMs: number, fresh: boolean): Promise<void> {
  if (!/^window:\d+:\d+$/.test(sourceId)) throw new Error('bad source id');
  // Verify the window is the game IMMEDIATELY before capturing it (no cache).
  const hwnd = hwndFromSourceId(sourceId);
  if (!hwnd || (await isGameWindow(hwnd, { fresh: true })) !== 'yes') throw new Error('window is not the verified game window');
  destroyCaptureWindow();
  try {
    // Packaged app: the page lives in <app>/dist (inside app.asar), listed in REQUIRED_APP_FILES. A file: page is a secure context.
    const page = path.join(app.getAppPath(), 'dist', 'bodycam-live.html');
    const ses = session.fromPartition('bodycam-live');
    ses.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
    capWin = new BrowserWindow({ show: false, width: size.width, height: size.height, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: ses } });
    await capWin.loadFile(page);
    await withTimeout(capWin.webContents.executeJavaScript(startScript(sourceId, fps, size, fresh)), timeoutMs, 'capture start');
  } catch (err) {
    destroyCaptureWindow();
    throw err;
  }
}

/**
 * One JPEG of the open stream; null = none right now (none yet, or the last frame is old). `bars`: exactly `size`
 * with black bars (live view), otherwise the game's own shape within `size`. Throws 'capture ended' when the window closed.
 */
async function drawFrame(quality: number, size: { width: number; height: number }, bars: boolean): Promise<Buffer | null> {
  if (!capWin || capWin.isDestroyed()) return null;
  const url: string | null = await withTimeout(capWin.webContents.executeJavaScript(drawScript(quality, size, bars)), CAPTURE_JS_TIMEOUT_MS, 'capture frame');
  if (url === 'ended') throw new Error('capture ended (the game window closed)');
  if (!url || !url.startsWith('data:image/jpeg;base64,')) return null;
  return Buffer.from(url.slice('data:image/jpeg;base64,'.length), 'base64');
}

/** drawFrame on the kept stream; an ended or repeatedly silent stream is let go. */
async function keptFrame(quality: number, size: { width: number; height: number }, bars: boolean): Promise<Buffer | null> {
  try {
    if (!capWin || capWin.isDestroyed() || capWin.webContents.isCrashed()) {
      kept.drop();
      return null;
    }
    const jpeg = await drawFrame(quality, size, bars);
    keptFailures = 0;
    if (jpeg) kept.worked();
    return jpeg;
  } catch (err) {
    if (/capture ended/.test((err as Error).message) || ++keptFailures >= KEPT_MAX_FAILURES) {
      keptFailures = 0;
      logger.info(MODULE_NAME, `Capture stream let go: ${(err as Error).message}`);
      kept.drop();
    }
    throw err;
  }
}

/**
 * The corner of the picture the body cam has already taken, for reading the game's position text (Windows). Nothing
 * is opened or asked of the stream for it: null when no body cam runs or its picture is older than `maxAgeMs`.
 */
export async function bodycamCorner(width: number, height: number, maxAgeMs: number): Promise<{ width: number; height: number; full: [number, number]; data: Uint8Array; at: number } | null> {
  if (!kept.sourceId || !capWin || capWin.isDestroyed()) return null;
  const got: { width: number; height: number; full: [number, number]; data: string; age: number } | null = await withTimeout(capWin.webContents.executeJavaScript(cornerScript(width, height, maxAgeMs)), CAPTURE_JS_TIMEOUT_MS, 'capture corner');
  if (!got) return null;
  const { age, data, ...rest } = got;
  return { ...rest, data: Buffer.from(data, 'base64'), at: Date.now() - age };
}

/** The picture for the screenshots on Windows. */
async function stillPicture(sourceId: string): Promise<ReturnType<typeof nativeImage.createFromBuffer> | null> {
  await kept.ensure(keyFor(sourceId));
  const jpeg = await keptFrame(92, BODYCAM_THUMB, false);
  return jpeg ? nativeImage.createFromBuffer(jpeg) : null;
}

async function openCapture(sourceId: string, size: { width: number; height: number }, fps: number): Promise<void> {
  if (listsWithoutPictures(process.platform)) {
    // the window was verified by findGameWindow just now, and again before the stream was first opened
    watchedAt = Date.now();
    await kept.ensure(keyFor(sourceId));
    capSourceId = sourceId;
    capMode = 'media';
    return;
  }
  closeCapture();
  capSourceId = sourceId;
  try {
    await openStream(sourceId, size, fps, CAPTURE_JS_TIMEOUT_MS, false);
    capMode = 'media';
  } catch (err) {
    if (/not the verified game window|bad source id/.test((err as Error).message)) throw err;
    logger.warn(MODULE_NAME, `Live getUserMedia capture unavailable (${(err as Error).message}); falling back to ~1 fps thumbnails`);
    capMode = 'thumb';
  }
}

async function grabFrame(quality: number, size: { width: number; height: number }): Promise<{ jpeg: Buffer; blank: boolean } | null> {
  if (capMode === 'media') {
    if (listsWithoutPictures(process.platform)) watchedAt = Date.now();
    const jpeg = listsWithoutPictures(process.platform) ? await keptFrame(quality, size, true) : await drawFrame(quality, size, true);
    if (!jpeg) return null;
    const img = nativeImage.createFromBuffer(jpeg);
    return { jpeg, blank: img.isEmpty() || isBlankBitmap(img.toBitmap()) };
  }
  if (capMode === 'thumb' && capSourceId) {
    if (Date.now() - lastThumbAt < 1000) return null; // enumerating windows is costly: cap the fallback at ~1 fps
    lastThumbAt = Date.now();
    const sources = await gate.sources({ types: ['window'], thumbnailSize: size, fetchWindowIcons: false });
    const src = sources.find((x) => x.id === capSourceId); // exact id of the verified window only
    if (!src || src.thumbnail.isEmpty()) return null;
    return { jpeg: src.thumbnail.toJPEG(quality), blank: isBlankBitmap(src.thumbnail.toBitmap()) };
  }
  return null;
}
let lastStatus: BodycamStatus = { state: 'off', lastSentAt: null, framesSent: 0, lastBytes: null };

/** Diagnose button: every detection step once (incl. the PowerShell fallback) plus the window checks, each with its result. */
async function diagnose(): Promise<{ steps: DetectStep[]; summary: string }> {
  const d = await diagnoseGame();
  const steps: DetectStep[] = [...d.steps];
  const blocker = gate.unavailable() ?? (process.platform === 'linux' ? await linuxWindowCheckBlocker() : null);
  if (blocker) steps.push({ step: 'window check', ok: false, found: false, detail: blocker });
  else if (process.platform !== 'win32' && process.platform !== 'linux') steps.push({ step: 'window check', ok: false, found: false, detail: 'the body cam is only available on Windows and Linux' });
  if ((process.platform === 'win32' || process.platform === 'linux') && !blocker) {
    try {
      const sources = await gate.sources({ types: ['window'], thumbnailSize: { width: 16, height: 9 }, fetchWindowIcons: false });
      steps.push({ step: 'windows', ok: true, found: sources.length > 0, detail: `${sources.length} capturable windows listed (titles are not shown)` });
      const matches = matchingWindows(sources, makeTitleMatcher(getBodycamSettings().titlePattern));
      steps.push({ step: 'window title', ok: true, found: matches.length === 1, detail: matches.length === 0 ? 'no window is titled exactly "Star Citizen"' : matches.length === 1 ? 'exactly one window titled "Star Citizen"' : `${matches.length} windows are titled like the game (capturing nothing)` });
      if (matches.length === 1) {
        if (!listsWithoutPictures(process.platform)) steps.push({ step: 'window thumbnail', ok: true, found: !matches[0].thumbnail.isEmpty(), detail: matches[0].thumbnail.isEmpty() ? 'the window has no thumbnail (minimised?)' : 'window has a thumbnail' });
        const hwnd = hwndFromSourceId(matches[0].id);
        if (!hwnd) steps.push({ step: 'window handle', ok: false, found: false, detail: 'could not read the window handle from the capture source id' });
        else {
          const v = await isGameWindow(hwnd, { fresh: true });
          steps.push({ step: 'window owner', ok: v !== 'unknown', found: v === 'yes', detail: v === 'yes' ? 'the window belongs to StarCitizen.exe' : v === 'no' ? 'the window is NOT owned by StarCitizen.exe (capturing nothing)' : `the ownership check could not run (${process.platform === 'linux' ? 'xprop' : 'PowerShell'} failed or timed out)` });
        }
      }
    } catch (err) {
      steps.push({ step: 'windows', ok: false, found: false, detail: `could not list windows: ${(err as Error).message}` });
    }
  }
  const failing = steps.find((s) => !s.ok || !s.found);
  return { steps, summary: d.running ? (failing ? `Game detected; problem: ${failing.step} - ${failing.detail}` : 'Everything checks out') : (d.error ? `Could not check for the game: ${d.error}` : d.launcherOnly ? 'Only the launcher is running; start the game itself (StarCitizen.exe)' : 'Star Citizen was not detected as running') };
}

function isOnline(): boolean {
  return getAuthStatus().isAuthenticated && getServerLink().authenticated;
}

/** A connection that is replaced never calls back: give up after this long. */
const ACK_GIVE_UP_MS = 15_000;
function emitAck<T = any>(event: string, payload?: unknown): Promise<T | undefined> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(undefined), ACK_GIVE_UP_MS);
    const done = (ack: T | undefined) => {
      clearTimeout(t);
      resolve(ack);
    };
    const sent = getServerLink().sendWithAck(event, payload ?? {}, (ack) => done(ack));
    if (!sent) done(undefined);
  });
}

/** The player used "Stop sharing everything" on voidlog.gg: the server refuses this app's saved opt-in until they turn it on again. */
let stoppedOnWebsite = false;
/** "My party" is on here, but the server does not share with the party and did not say the player turned it off. */
let partyNotShared = false;

/** The player's own click is being sent: valid this long, so that a reconnect hours later does not repeat it. */
const EXPLICIT_MS = 60_000;
let explicitUntil = 0;
let sync: BodycamSync | null = null;

/**
 * Tell the server which orgs may see the frames (or stop): the newest settings, whatever they are by now. The server
 * stores it; bodycam-sync.ts repeats it until it is confirmed.
 */
async function sendSettings(newest: () => boolean): Promise<SyncAck> {
  const s = getBodycamSettings();
  if (!(s.enabled && audience(s))) {
    live?.stop('sharing off');
    return emitAck('bodycam_stop');
  }
  const explicit = Date.now() < explicitUntil;
  const ack = await emitAck<{ ok?: boolean; error?: string; retryInMs?: number; live?: LiveParams | null; stoppedOnWebsite?: boolean; party?: boolean; partyOff?: boolean }>('bodycam_config', { orgs: s.orgs, allowLive: s.allowLive, party: s.party, partyLive: s.partyLive, ...(explicit ? { explicit: true } : {}) });
  if (!ack?.ok || !newest()) return ack;
  explicitUntil = 0;
  // A saved setting never turns the party on; and only a "no" the player gave takes the choice away here.
  const party = partyAnswer(explicit, s.party, ack);
  if (partyNotShared !== (party === 'not-shared')) {
    partyNotShared = party === 'not-shared';
    settingsChanged();
  }
  if (party === 'turned-off') {
    (store as any).delete('bodycamParty');
    (store as any).delete('bodycamPartyLive');
    applyRunState();
    settingsChanged();
    void sync?.changed(false);
  } else if (ack.stoppedOnWebsite) {
    // Stopped on the website: switch off here too, so nothing is captured or uploaded, and say why.
    stoppedOnWebsite = true;
    logger.info(MODULE_NAME, 'Body cam was stopped on voidlog.gg; switched off here until turned on again');
    saveBodycamSettings({ enabled: false });
    applyRunState();
  } else {
    stoppedOnWebsite = false;
    // A viewer may already be watching (e.g. after a reconnect): the server includes the live params.
    if (ack.live) live?.start(ack.live);
  }
  return ack;
}

const toWindows = (channel: string, ...args: unknown[]) => {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(channel, ...args);
};
const settingsChanged = () => toWindows('bodycam:settings-changed');

function serverSync(): BodycamSync {
  return (sync ??= new BodycamSync({
    isOnline,
    send: sendSettings,
    pending: { get: () => (store as any).get('bodycamOffPending') === true, set: (v) => (store as any).set('bodycamOffPending', v) },
    onSlow: () => {
      refreshBanner();
      settingsChanged();
    },
  }));
}
/** Something is switched off and no confirmation has arrived: no picture leaves this PC. */
const held = () => sync?.held === true;

function applyRunState(): void {
  const s = getBodycamSettings();
  sharer?.resume();
  if (s.enabled && audience(s)) {
    sharer?.start();
    // Always-visible indicator while screenshots are being shared (tray tooltip + menu entry).
    refreshBanner();
  } else {
    sharer?.stop();
    refreshBanner();
  }
  if (!(s.enabled && liveAllowed(s))) live?.stop('live view off');
}

/** Tray text: screenshots, or LIVE with the viewer count while a live stream is running. */
function refreshBanner(): void {
  const s = getBodycamSettings();
  if (sync?.slow) return setBodycamTrayState({ text: 'Body cam: not switched off yet, trying again', onStop: () => void stopSharing(), live: false });
  if (!(s.enabled && audience(s))) return setBodycamTrayState(null);
  if (blocked()) return setBodycamTrayState({ text: 'Body cam is on, but not available: nothing is shared', onStop: () => void stopSharing(), live: false });
  const text = liveStatus.state === 'live' || (live?.active && liveStatus.viewers > 0)
    ? `LIVE - being watched by ${liveStatus.viewers}`
    : `Sharing game screenshots with ${audienceText(s)}`;
  const isLive = liveStatus.state === 'live' || (!!live?.active && liveStatus.viewers > 0);
  setBodycamTrayState({ text, onStop: () => void stopSharing(), live: isLive });
}

/** Switch sharing off (tray "Stop", notification action, settings). The server deletes the frame immediately. */
export async function stopSharing(): Promise<void> {
  const before = getBodycamSettings();
  const had = before.party !== undefined;
  const after = saveBodycamSettings({ enabled: false, allowLive: false, ...(had ? { party: false, partyLive: false } : {}) });
  explicitUntil = 0;
  live?.stop('stopped');
  const told = serverSync().changed(takesAway(before, after));
  applyRunState();
  await told;
  settingsChanged();
}

/** One-time notice when sharing resumes on its own at app launch. */
function announceAutoResume(): void {
  const s = getBodycamSettings();
  if (!(s.enabled && audience(s)) || gate.unavailable()) return; // nothing is shared then
  const body = `VOIDLOG is sharing small screenshots of your Star Citizen window with ${audienceText(s)} while the game runs${liveAllowed(s) ? ', and they may open a live view' : ''}. Click to open settings.`;
  try {
    if (Notification.isSupported()) {
      // Shown even when general notifications are off: this is a privacy notice.
      const n = new Notification({ title: 'Game screenshot sharing is ON', body, actions: [{ type: 'button', text: 'Stop sharing' }], silent: false });
      n.on('click', () => {
        createSettingsWindow();
      });
      n.on('action', () => void stopSharing()); // action buttons: macOS only; Windows users use the tray menu entry
      n.show();
    }
  } catch (err) {
    logger.warn(MODULE_NAME, `Could not show the sharing notice: ${(err as Error).message}`);
  }
}

/** Toast when somebody starts watching the live view (viewers 0 -> N). */
function announceViewer(): void {
  const tags = getBodycamSettings().orgs.join(', ');
  try {
    if (Notification.isSupported()) new Notification({ title: 'Live view is being watched', body: `Someone is watching your game view (${tags}).`, silent: false }).show();
  } catch (err) {
    logger.warn(MODULE_NAME, `Could not show the live-view notice: ${(err as Error).message}`);
  }
}

/** Only the settings window may read/change body-cam settings. */
function assertSettingsSender(e: IpcMainInvokeEvent): void {
  const win = getSettingsWindow();
  if (!win || win.isDestroyed() || e.sender !== win.webContents) throw new Error('bodycam settings can only be changed from the settings window');
}

function pushStatus(): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('bodycam:status', lastStatus);
}

export function initBodycam(): void {
  if (sharer) return;
  sharer = new BodycamSharer({
    // The capture loop only asks "does anyone get these": the party counts like an org.
    getSettings: () => {
      const g = getBodycamSettings();
      return { ...g, orgs: audience(g) ? [...g.orgs, ...(g.party ? ['party'] : [])] : [] };
    },
    unavailable: blocked,
    isGameRunning,
    gameDetail: gameStatusMessage,
    // The title alone is not enough: the window must belong to StarCitizen.exe (fails closed).
    isGameWindow: async (hwnd) => {
      const v = await isGameWindow(hwnd);
      return v === 'yes' ? true : v === 'no' ? false : 'unknown';
    },
    resync: () => serverSync().sync(),
    isOnline,
    // Window sources only (never 'screen'), small thumbnails, through the gate.
    getWindowSources: (opts) => gate.sources(opts),
    ...(listsWithoutPictures(process.platform) ? { still: stillPicture, releaseStill: () => kept.release() } : {}),
    // asked again here: something may have been switched off while the picture was taken
    upload: async (frame, capturedAt) => (held() || !audience(getBodycamSettings()) || !getBodycamSettings().enabled ? undefined : emitAck('submit_bodycam', { clientId: getPersistedClientId(), frame, capturedAt })),
    onStatus: (st) => {
      const was = lastStatus.state;
      lastStatus = st;
      if (was !== st.state && (was === 'unavailable' || st.state === 'unavailable')) refreshBanner();
      pushStatus();
    },
    log: (lvl, msg) => logger[lvl === 'debug' ? 'debug' : lvl](MODULE_NAME, msg),
  });
  live = new LiveSharer({
    getSettings: () => {
      const g = getBodycamSettings();
      return { enabled: g.enabled, allowLive: liveAllowed(g), orgs: [...g.orgs, ...(g.party ? ['party'] : [])] };
    },
    unavailable: blocked,
    isGameRunning,
    isOnline,
    findWindow: findGameWindow,
    windowAlive,
    openCapture,
    grab: grabFrame,
    closeCapture,
    send: (jpeg) => !held() && getServerLink().send('submit_bodycam_live', { frame: jpeg }),
    onStatus: (st) => {
      const before = liveStatus.viewers;
      liveStatus = st;
      if (before === 0 && st.viewers > 0) announceViewer();
      refreshBanner();
      for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('bodycam:live-status', st);
    },
    log: (lvl, msg) => logger[lvl === 'debug' ? 'debug' : lvl](MODULE_NAME, msg),
  });
  // Server tells us when someone starts/stops watching (and re-sends start every 20 s as a keepalive).
  getServerLink().onServer('bodycam_live_start', (p: any) => {
    const n = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    live?.start({ fps: n(p?.fps, 5), width: Math.min(640, Math.max(64, n(p?.width, 480))), height: Math.min(360, Math.max(36, n(p?.height, 270))), maxFrameBytes: n(p?.maxFrameBytes, 10_000), maxKbps: n(p?.maxKbps, 400), viewers: n(p?.viewers, 1) });
  });
  getServerLink().onServer('bodycam_live_stop', () => live?.stop('stopped', { soft: true })); // keeps the hidden capture warm for 10 s
  getServerLink().onServer('bodycam_live_rejected', (p: any) => live?.noteServerRejection(String(p?.reason ?? 'unknown').slice(0, 200)));
  getServerLink().on('unauthenticated', () => live?.stop('disconnected'));
  watchGame('bodycam'); // shared detector (signals first, slow-tolerant process check)
  getServerLink().on('authenticated', () => {
    sharer?.resume(); // a reconnect clears a "server is not sharing" pause
    void serverSync().sync();
  });
  // Windows: the kept stream ends the moment there is nobody to capture for
  onGamePoll((running) => {
    // the next game is a new window: what failed before says nothing about it
    if (!running) kept.reset();
  });
  onAuthChange((signedIn) => {
    if (signedIn) return;
    live?.stop('signed out');
    kept.release();
  });
  serverSync();
  applyRunState();
  announceAutoResume();
  void serverSync().sync();
}

export async function shutdownBodycam(): Promise<void> {
  sharer?.stop();
  live?.stop('shutdown');
  sync?.stop();
  setBodycamTrayState(null);
  unwatchGame('bodycam');
  // Deliberately keep the opt-in; the frame expires on the server within 120 s.
}

/** The player's own camera, for the Telemetry page's body-cam widget (read-only). */
export function getOwnCamStatus(): { sharing: boolean; live: boolean; viewers: number; stoppedOnWebsite: boolean } {
  const s = getBodycamSettings();
  const isLive = liveStatus.state === 'live' || (!!live?.active && liveStatus.viewers > 0);
  return { sharing: s.enabled && audience(s), live: isLive, viewers: isLive ? liveStatus.viewers : 0, stoppedOnWebsite };
}

export function registerBodycamIpc(): void {
  ipcMain.handle('bodycam:get', async (e) => {
    assertSettingsSender(e);
    const server = isOnline() ? await emitAck('bodycam_get') : undefined;
    return { settings: publicSettings(), offNotConfirmed: sync?.slow === true, stoppedOnWebsite, partyNotShared: partyNotShared && getBodycamSettings().party === true, status: lastStatus, live: liveStatus, verifyProblem: lastStatus.detail === VERIFY_FAILED_MESSAGE, gameRunning: isGameRunning(), gameDetection: gameDetectionSummary(), online: isOnline(), server: server ?? null };
  });
  ipcMain.handle('bodycam:diagnose', async (e) => {
    assertSettingsSender(e);
    return diagnose();
  });
  ipcMain.handle('bodycam:set-settings', async (e, patch: Partial<BodycamSettings>) => {
    assertSettingsSender(e);
    const before = getBodycamSettings();
    const next = saveBodycamSettings(patch ?? {});
    // The player's own switch: turning sharing on here is explicit (it may lift a stop made on the website).
    const turnedOn = next.enabled && audience(next) && !(before.enabled && audience(before));
    // The server turns the party on only for the player's own click.
    const partyOn = next.enabled && ((patch?.party === true && !before.party) || (patch?.partyLive === true && !before.partyLive));
    if (turnedOn) {
      gate.rearm();
      kept.reset();
    }
    if (turnedOn || partyOn) explicitUntil = Date.now() + EXPLICIT_MS;
    // first the hold, then the run state: nothing is captured for the old audience in between
    const told = serverSync().changed(takesAway(before, next));
    applyRunState();
    await told;
    return { settings: next, status: lastStatus, offPending: held() };
  });
}
