/** Wires the position to the app: clipboard, game detection, telemetry, and the automatic /showlocation (Windows). */
import { getOfflineMode } from '../config-manager';
import { gameFolderFound } from '../channel-manager';
import { otherAppTyping } from '../test-build';
import { app, clipboard, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { getTelemetrySettings, getCurrentLogPath, getLearnedTurns, setLearnedTurns } from '../config-manager';
import { isGameRunning, watchGame, unwatchGame } from '../game-state';
import { getGameBuild, getTelemetryRecorder, getTelemetryService, sharesPosition } from '../telemetry/telemetry-manager';
import type { LivePosition } from '../../../shared/location/carry';
import { ENDS_BRIDGE, LocationService } from './location-service';
import { turnStore } from './learned-turns';
import { AutoAsk, ARRIVAL_MS, NO_FOLDER, type AutoDeps } from './auto-ask';
import { HudWatch, HUD_EVERY_MS } from './hud-watch';
import { readCorner, releaseReader } from './hud-capture';
import { ctrlGuard } from './ctrl-guard';
import { namesDisplayInfo } from '../telemetry/user-cfg';
import type { View } from '../../../shared/location/hud-view';
import { useGoalSystem } from './mission-goals';
import { clipboardEmpty, readOpenText, saveClipboard } from './clipboard-guard';
import { knownSharing } from '../sharing';
import { SituationWatch } from './situation';
import { inTown } from './in-town';
import { sendMoment } from './moments-sender';
import { MomentWatch, type MomentEvent } from './moment-watch';
import { onOwnShipLost } from './ship-lost';
import type { MomentFacts } from '../../../shared/location/moments';
import { siteNamed } from '../../../shared/location/geo';
import { motionOf, shipSample } from './motion';
import { kitStore } from '../kit-live';
import { positionLine } from '../../../shared/location/route-words';
import { keyName } from '../../../shared/location/keys';
import { initOwnMarkers } from './own-markers';
import { fromMap, initRoute, routeJumpTarget, routeNeedsReading, routeRunning, stopRoute } from './route-manager';
import { isGameWindow, winKeys, type WinKeys } from './win-keys';
import { jumpLine, stepJump } from './jump-estimate';
import { AfterJump } from '../../../shared/location/after-jump';
import { positionOf, PositionSender, type Gone, type Source } from './position-sender';
import { ownExactFrom } from '../telemetry/own-map';
import { motionLink, sendTelemetry } from '../server-connection';
import { liveNow, startMotionStream } from './motion-stream';
import { getActiveChannelName } from '../channel-manager';
import * as logger from '../logger';

const MODULE_NAME = 'ShowLocation';

/** How often the player's keys are looked at. */
const AUTO_TICK_MS = 50;
const FIGHT = new Set(['vehicle_damaged', 'shields_down', 'countermeasure_used', 'player_downed', 'low_health']);

const streaming = () => getTelemetryService()?.status === 'streaming';
/** A jump shorter than this is not checked for an answer from before it. */
const EARLY_JUMP_M = 100_000;
/** How long the jump under way, or the last one, is, in metres; 0 = not known. */
let jumped = 0;
const snapshot = (now: number) => getTelemetryService()?.local.snapshot(now);
const motion = (now: number) => {
  const s = getTelemetryService();
  return s ? motionOf(s.state, now, snapshot(now)?.trip?.stage === 'travelling') : null;
};

/** The player's system, when the game has named it. */
function systemOf(now: number): string | null {
  const id = snapshot(now)?.where?.path[0]?.id?.toLowerCase() ?? '';
  return ['stanton', 'pyro', 'nyx'].find((n) => id.includes(n)) ?? null;
}
useGoalSystem(() => systemOf(Date.now()));

const service = new LocationService({
  readClipboard: () => readOpenText(clipboard, winKeys()),
  clipboardSeq: () => winKeys()?.clipboardSeq() ?? null,
  enabled: () => getTelemetrySettings().locationFromClipboard,
  onRead: () => auto?.playerRead(),
  onEnded: (why) => logger.info(MODULE_NAME, `position ended: ${why}`),
  onEstimate: (r) => logger.info(MODULE_NAME, `jump estimate (${r.kind}): the reading was ${r.off} m off (± said ${r.said} m)`),
  onReading: (r) => logger.info(MODULE_NAME, `reading: the carried position was ${r.off} m off (± said ${r.said} m) after ${r.seconds} s, at ${r.speed} m/s, direction ${r.course ? 'known' : 'not known'}`),
  onFix: (fix) => getTelemetryRecorder()?.notePosition(fix),
  gameRunning: isGameRunning,
  streaming,
  motion,
  places: (now) => snapshot(now)?.where?.path.map((x) => x.name) ?? [],
  onTurn: (body, latitude, longitude, used, unnamed) => logger.info(MODULE_NAME, `site check on ${body}${unnamed ? ' (on the ground at a site the game did not name)' : ''}: off by ${latitude} degrees of latitude, ${longitude} of longitude${used ? ', turn now corrected' : ''}`),
  system: (now) => systemOf(now),
  onTurnRead: (body, degrees) => logger.info(MODULE_NAME, `turn of ${body} read off the display: ${degrees} degrees`),
  onTurnDropped: (body) => logger.info(MODULE_NAME, `turn of ${body}: a later reading says otherwise, learned anew`),
  turns: turnStore({ read: getLearnedTurns, write: setLearnedTurns, game: getGameBuild }),
});

/** The game's own settings file, looked at now and then (read only). */
let cfgNamed = { at: 0, is: false };
function displayInfoNamed(): boolean {
  if (Date.now() - cfgNamed.at > 10_000) {
    let is = false;
    try {
      is = namesDisplayInfo(fs.readFileSync(path.join(path.dirname(getCurrentLogPath()), 'user.cfg'), 'utf8'));
    } catch {
      // no user.cfg
    }
    cfgNamed = { at: Date.now(), is };
  }
  return cfgNamed.is;
}

/** The position read off the game's own debug text, whenever that is on the screen (Windows). */
const hud = new HudWatch({
  wanted: () => {
    const s = getTelemetrySettings();
    return s.locationFromDisplay && s.locationFromClipboard && isGameRunning() && streaming() && !!winKeys();
  },
  inGame: (now) => motion(now) !== null,
  named: displayInfoNamed,
  read: readCorner,
  release: releaseReader,
  motion,
  system: systemOf,
  take: (p, at, root, bare) => service.take(p, at, root, bare),
  log: (line) => logger.info(MODULE_NAME, line),
});
let hudTimer: NodeJS.Timeout | null = null;

/** Where the camera looks, while the game's text is being read; null otherwise. Stays on this PC. */
export const getViewDirection = (): View | null => hud.view;
/** The camera's direction in the system's frame, for the compass in open space. Stays on this PC. */
export const getCamera = (): [number, number, number] | null => hud.camera;

/** How often the camera's row alone is read while the compass in space wants it. */
const CAMERA_MS = 250;
let cameraTimer: NodeJS.Timeout | null = null;
export function watchCamera(on: boolean): void {
  if (on) cameraTimer ??= setInterval(() => void hud.lookCamera(), CAMERA_MS);
  else if (cameraTimer) (clearInterval(cameraTimer), (cameraTimer = null));
}

let auto: AutoAsk | null = null;
let autoTimer: NodeJS.Timeout | null = null;
let autoStatus = '';
let lastFightAt: number | null = null;
let lastHealth: number | null = null;
/** Operator modes in which the seat is busy with something else than flying. */
const WORKED = new Set(['Turret', 'Missiles', 'Scanning', 'Mining', 'Refuelling', 'Salvage']);
const watch = new SituationWatch();
let keyDown = false;

/** What the need for a new reading is worked out from. */
function situation(now: number): ReturnType<AutoDeps['situation']> {
  const m = motion(now);
  const trip = snapshot(now)?.trip;
  if (trip?.stage === 'travelling' && trip.distance) jumped = Math.max(jumped, trip.distance);
  const liveSince = service.liveSince;
  if (!m || liveSince === null) return null;
  return watch.next(m, service.carried, { gapS: getTelemetrySettings().locationAskGap, liveSince, inTown: inTown(snapshot(now)?.where) }, now);
}

/** The route's key: a reading asked for on the player's word. false: it can't be asked for here. */
export function askForRoute(): boolean {
  if (!auto || hud.working || !getTelemetrySettings().locationFromClipboard) return false;
  auto.askOnce('route key');
  return true;
}
/** Keys stayed held after it. */
export const keysInTheWay = (): boolean => !!auto?.letGo;

/** In a ship, when keys have long held a due reading back: how loose the position is, and the key that renews it. */
export function keysLine(now: number): string | null {
  const s = getTelemetrySettings();
  const m = motion(now);
  return positionLine({
    keysOverdue: !!auto?.keysOverdue, aboard: !!m?.aboard, quantum: !!m?.quantum, lastFightAt, now,
    error: getLivePosition()?.error ?? null, key: s.locationFromClipboard ? keyName(s.locationAskKey) : '',
  });
}

/** Why a reading due for long is not asked for, in a few words. */
export const overdueWhy = (): string => auto?.overdue ?? '';

/** For the route box: is a position on its way, and what is in the way of it. */
export function positionOnItsWay(now: number): { fetching: boolean; auto?: string; why?: string; byHand: boolean; silent?: boolean } {
  const s = situation(now);
  const settings = getTelemetrySettings();
  // off, or two tries in a row without an answer: the player's own reading is the sure way now
  const byHand = !hud.working && (!auto || auto.unanswered || !settings.locationAutoAsk || !settings.locationFromClipboard);
  if (!s || !auto?.willAsk(s.situation, s.fixAt, s.arrivedAt)) return { byHand, fetching: !!auto?.asking };
  return { byHand, fetching: auto.asking || (s.arrivedAt !== null && now - s.arrivedAt < ARRIVAL_MS && !auto.inTheWay), auto: auto.inTheWay, why: auto.waitingFor, silent: auto.silent };
}

function moment(now: number): ReturnType<AutoDeps['moment']> {
  const s = getTelemetryService();
  const snap = snapshot(now);
  const foot = s?.state.self(now).foot;
  const vehicle = (s?.state.section('vehicle', now)?.state ?? {}) as { flight?: { state?: { gear?: unknown; is_landed?: unknown } } };
  const flight = vehicle.flight?.state;
  const landed = flight?.is_landed === true || flight?.is_landed === 'true';
  const actor = (s?.state.section('actor', now)?.state ?? {}) as { seat_name?: unknown; crew_role?: unknown };
  // on foot the game has no event for being hurt short of low health: losing any counts
  if (foot?.health != null && lastHealth !== null && foot.health < lastHealth) lastFightAt = now;
  lastHealth = foot?.health ?? null;
  return {
    seated: !!motion(now)?.aboard,
    ship: s ? shipSample(s.state, now) : undefined,
    gunInHand: !!kitStore.kit.slots.hand,
    turret: WORKED.has(snap?.operator ?? '') || /turret/i.test(`${actor.seat_name ?? ''} ${actor.crew_role ?? ''}`),
    menu: snap?.game?.menu === true || (!!snap?.game?.stage && snap.game.stage !== 'In game'),
    down: !!(foot?.downed || foot?.dead),
    lastFightAt,
    landing: !landed && String(flight?.gear ?? '').endsWith('DEPLOYED'),
    jumping: snap?.trip?.stage === 'travelling' || snap?.quantum?.phase === 'aligning',
  };
}

function autoAsk(win: WinKeys): AutoAsk {
  const marker = path.join(app.getPath('userData'), 'paste-key-down');
  const send = ctrlGuard(win.send, win.down, {
    there: () => fs.existsSync(marker),
    set: (down) => (down ? fs.writeFileSync(marker, '') : fs.rmSync(marker, { force: true })),
  });
  return new AutoAsk({
    keys: {
      send,
      pasteScan: win.pasteScan,
      down: win.down,
      anyHeld: (except) => win.anyHeld(except),
      mouseHeld: win.mouseHeld,
      heldKeys: win.heldKeys,
      now: win.now,
      inputIdleMs: win.inputIdleMs,
      sticks: win.sticks ?? undefined,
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
    elsewhere: () => hud.working,
    gameRunning: isGameRunning,
    situation,
    moment,
    readClipboard: () => readOpenText(clipboard, win),
    saveClipboard: () => saveClipboard(win, (line) => auto?.note(line)),
    routeSince: routeNeedsReading,
    clipboardPrivate: () => win.clipboardPrivate(),
    clipboardEmpty: () => clipboardEmpty(clipboard, win),
    clipboardKinds: () => win.clipboardFormatNames()?.join(', ') ?? '',
    noTelemetryWhy: () => (gameFolderFound() ? null : NO_FOLDER),
    otherApp: () => otherAppTyping(),
    take: (p, at) => {
      // asked the moment a jump ends, the game could still name the place it left: not a tenth of the way from there
      const old = service.carried;
      // said once only: a second answer from there is believed, the jump's length may be what is wrong
      const length = jumped;
      jumped = 0;
      if (old?.ended === 'quantum' && length > EARLY_JUMP_M && Math.hypot(p.x - old.point.x, p.y - old.point.y, p.z - old.point.z) < length / 10) return false;
      service.take(p, at);
      return true;
    },
    ignoreClipboard: () => service.ignoreClipboard(),
    status: (text) => (autoStatus = text),
    log: (line) => logger.info(MODULE_NAME, line),
  });
}

const sender = new PositionSender((position, onRefused, reason) =>
  sendTelemetry({ kind: 'position', position, ...(reason ? { reason } : {}) }, getActiveChannelName(), onRefused));

/** Why there is no position to send, should there be none. */
function gone(): Gone {
  if (!getTelemetrySettings().locationFromClipboard || !sharesPosition()) return 'off';
  if (!isGameRunning()) return 'closed';
  return service.carried?.ended === 'quantum' || motion(Date.now())?.quantum ? 'jump' : 'none';
}
let sendTimer: NodeJS.Timeout | null = null;

let sendingSaid = '';
/** In the log, when it changes: whether the position goes to the server, and why not. */
function noteSending(): void {
  if (!streaming()) return;
  const now = !getTelemetrySettings().telemetryShare ? 'off: sharing live telemetry is switched off'
    : sharesPosition() ? 'on'
    : !knownSharing() ? 'off: the sharing settings are not read yet'
    : 'off: location and live telemetry are not both shared';
  if (now !== sendingSaid) logger.info(MODULE_NAME, `Position sending ${(sendingSaid = now)}`);
}

function momentFacts(now: number): MomentFacts {
  const names = snapshot(now)?.where?.path.map((x) => x.name) ?? [];
  const system = systemOf(now);
  return { now, position: service.position(), point: service.carried?.point ?? null, site: siteNamed(names, system), system };
}

/** Own death and the ship left behind, for the private markers on the map (the website's switch decides whether they are kept). */
function momentWatch(): MomentWatch {
  const file = path.join(app.getPath('userData'), 'ship-marker.json');
  return new MomentWatch({
    // only from the running game (when it closes, telemetry reports the ship as left too), and only while shared
    wanted: () => streaming() && isGameRunning() && getTelemetrySettings().telemetryShare && !getOfflineMode(),
    facts: momentFacts,
    motion,
    ship: (now) => getTelemetryService()?.state.self(now).ship?.className ?? null,
    send: (moment) => void sendMoment(moment),
    store: {
      load: () => {
        try {
          const m = JSON.parse(fs.readFileSync(file, 'utf8'));
          return typeof m?.ship === 'string' && typeof m?.at === 'number' ? { ship: m.ship, at: m.at } : null;
        } catch {
          return null;
        }
      },
      save: (mark) => {
        try {
          if (mark) fs.writeFileSync(file, JSON.stringify(mark));
          else fs.rmSync(file, { force: true });
        } catch (err) {
          logger.info(MODULE_NAME, `ship marker not remembered: ${(err as Error).message}`);
        }
      },
    },
  });
}
let moments: MomentWatch | null = null;

/** One tick of following the jump: where it goes is drawn on the own map, where it ended is put on the maps. */
const afterJump = new AfterJump();
/** Nothing seen of where the player was holds any more. */
function playerElsewhere(): void {
  service.elsewhere();
  afterJump.reset();
}
function followJump(now: number): void {
  const snap = snapshot(now);
  // another server or a new start of the game goes through these
  if (snap?.game?.stage === 'Main menu' || snap?.game?.stage === 'Loading') return playerElsewhere();
  const s = getTelemetryService();
  const reading = {
    now, stage: snap?.trip?.stage ?? null, distance: snap?.trip?.distance ?? null, progress: snap?.trip?.progress ?? null,
    heading: (s ? shipSample(s.state, now)?.heading : null) ?? null, altitude: motion(now)?.altitude ?? null,
    position: service.position(), known: routeJumpTarget(),
  };
  const after = afterJump.step(reading, stepJump(reading), jumpLine(now));
  // after the line above: where the jump began is read off the position as it was
  if (reading.stage === 'travelling') service.jumping(now);
  if (after === 'left') service.leftBody();
  else if (after) service.estimate(after, now);
}

function source(): Source {
  const on = service.onMap();
  if (!on) return null;
  const { position, point, kind, near, carry } = on;
  const m = service.said(Date.now());
  // a last place stands still: no speed, course or climb
  return { position, point, kind, near, heading: m?.heading ?? null, speed: carry ? m?.speed ?? null : null, aboard: !!m?.aboard, climb: carry && !carry.noClimb ? carry.climb : undefined, course: carry?.course, drift: carry?.drift, velocity: carry?.straight?.v };
}

/** An old last place stays on this PC: what others see of an ended position, and for how long, is the server's. */
const uploaded = (s: Source): Source => (s?.kind === 'last' ? null : s);

function registerIpc(): void {
  ipcMain.handle('location:auto', () => ({ available: !!winKeys(), status: autoStatus, ...auto?.view, display: hud.working }));
  ipcMain.handle('location:copy-history', () => {
    const lines = auto?.history ?? [];
    if (lines.length) clipboard.writeText(lines.join('\n'));
    return lines.length;
  });
}

export function initLocation(): void {
  registerIpc();
  getTelemetryService()?.on('status', (status: string) => {
    if (status === 'streaming') watchGame('location');
    else unwatchGame('location');
  });
  moments = momentWatch();
  onOwnShipLost((name) => {
    service.quiet();
    moments?.shipLost(name);
  });
  getTelemetryService()?.on('event', (e: MomentEvent) => {
    if (FIGHT.has(e.type)) lastFightAt = Date.now();
    if (ENDS_BRIDGE.has(e.type)) service.quiet();
    moments?.event(e);
    // after the death marker has taken the spot
    if (e.type === 'player_dead' || e.type === 'player_respawn') playerElsewhere();
  });
  service.start();
  initRoute(winKeys());
  initOwnMarkers(fromMap);
  // the same switches as the map's place and jumps; who sees it is the server's rules
  sendTimer = setInterval(() => (noteSending(), followJump(Date.now()), moments?.tick(), sender.tick(uploaded(source()), streaming() && sharesPosition(), Date.now(), gone())), 500);
  // the app's own Map page has the player's position from here, without the server
  ownExactFrom((now) => {
    const s = streaming() && !motion(now)?.quantum ? source() : null;
    const out = s ? positionOf(s, now) : null;
    return out && s?.near ? { ...out, near: s.near } : out;
  });
  startMotionStream(getTelemetryService(), () => { const s = source(); return s && !s.kind && streaming() && sharesPosition() ? positionOf(s, Date.now()) : null; }, motionLink, (line) => logger.info(MODULE_NAME, line),
    () => {
      const s = getTelemetryService();
      if (!s || !streaming()) return null;
      const now = Date.now();
      return liveNow({
        telemetry: getTelemetrySettings().telemetryShare, position: sharesPosition(),
        vehicle: s.state.section('vehicle', now)?.state as Record<string, any> | undefined, foot: s.state.self(now).foot,
        trip: snapshot(now)?.trip, line: jumpLine(now),
      });
    });
  const win = winKeys();
  if (!win) return;
  hudTimer = setInterval(() => void hud.tick().catch(() => undefined), HUD_EVERY_MS / 2);
  auto = autoAsk(win);
  autoTimer = setInterval(() => {
    const settings = getTelemetrySettings();
    // with reading positions switched off altogether the own key is not looked at either
    const vk = settings.locationFromClipboard ? settings.locationAskKey : 0;
    const down = !!vk && win.down(vk);
    // one key for both: while there is a route, its handling is the one order
    if (down && !keyDown && isGameWindow(win.foreground()) && !(vk === settings.routeNextKey && routeRunning())) auto?.askOnce();
    keyDown = down;
    // jumps are followed also while nothing is asked
    situation(Date.now());
    void auto?.tick().catch(() => undefined);
  }, AUTO_TICK_MS);
}

export function stopLocation(): void {
  if (autoTimer) clearInterval(autoTimer);
  autoTimer = null;
  auto = null;
  watchCamera(false);
  if (hudTimer) clearInterval(hudTimer);
  hudTimer = null;
  hud.stop();
  if (sendTimer) clearInterval(sendTimer);
  sendTimer = null;
  sender.tick(null, false, Date.now(), 'closed');
  stopRoute();
  service.stop();
  unwatchGame('location');
}

/** The carried reading behind it (for the point in open space). */
export const getCarried = () => service.carried;

/** The player's own position now; null when there is nothing honest to say. */
export const getLivePosition = (): LivePosition | null => service.shown();
