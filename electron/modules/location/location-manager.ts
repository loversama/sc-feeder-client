/** Wires the position to the app: clipboard, game detection, telemetry, and the automatic /showlocation (Windows). */
import { clipboard, ipcMain } from 'electron';
import { getTelemetrySettings } from '../config-manager';
import { isGameRunning, watchGame, unwatchGame } from '../game-state';
import { getTelemetryService, sharesPosition } from '../telemetry/telemetry-manager';
import type { LivePosition } from '../../../shared/location/carry';
import { LocationService } from './location-service';
import { AutoAsk, ARRIVAL_MS, type AutoDeps } from './auto-ask';
import { clipboardEmpty, readOpenText, saveClipboard } from './clipboard-guard';
import { SituationWatch } from './situation';
import { sendMoment } from './moments-sender';
import { momentOf, type Moment, type MomentFacts } from '../../../shared/location/moments';
import { ShipWatch } from '../../../shared/location/ship-moments';
import { onOwnShipLost } from './ship-lost';
import { siteNamed } from '../../../shared/location/geo';
import { motionOf } from './motion';
import { initRoute, stopRoute } from './route-manager';
import { isGameWindow, winKeys, type WinKeys } from './win-keys';
import { PositionSender, type Gone, type Source } from './position-sender';
import { sendTelemetry } from '../server-connection';
import { getActiveChannelName } from '../channel-manager';
import * as logger from '../logger';

const MODULE_NAME = 'ShowLocation';

/** How often the player's keys are looked at. */
const AUTO_TICK_MS = 50;
const FIGHT = new Set(['vehicle_damaged', 'shields_down', 'countermeasure_used', 'player_downed', 'low_health']);

const streaming = () => getTelemetryService()?.status === 'streaming';
const snapshot = (now: number) => getTelemetryService()?.local.snapshot(now);
const motion = (now: number) => {
  const s = getTelemetryService();
  return s ? motionOf(s.state, now, snapshot(now)?.trip?.stage === 'travelling') : null;
};

/** The system the game names, if it does. */
function systemNow(now: number): string | null {
  const id = snapshot(now)?.where?.path[0]?.id?.toLowerCase() ?? '';
  return ['stanton', 'pyro', 'nyx'].find((n) => id.includes(n)) ?? null;
}

const service = new LocationService({
  readClipboard: () => readOpenText(clipboard, winKeys()),
  clipboardSeq: () => winKeys()?.clipboardSeq() ?? null,
  enabled: () => getTelemetrySettings().locationFromClipboard,
  onRead: () => auto?.playerRead(),
  onEnded: (why) => logger.info(MODULE_NAME, `position ended: ${why}`),
  gameRunning: isGameRunning,
  streaming,
  motion,
  places: (now) => snapshot(now)?.where?.path.map((x) => x.name) ?? [],
  onTurn: (body, latitude, longitude, used) => logger.info(MODULE_NAME, `site check on ${body}: off by ${latitude} degrees of latitude, ${longitude} of longitude${used ? ', turn now corrected' : ''}`),
  system: (now) => systemNow(now),
});

let auto: AutoAsk | null = null;
let autoTimer: NodeJS.Timeout | null = null;
let autoStatus = '';
let lastFightAt: number | null = null;
const watch = new SituationWatch();
let keyDown = false;

/** What the need for a new reading is worked out from. */
function situation(now: number): ReturnType<AutoDeps['situation']> {
  const m = motion(now);
  const liveSince = service.liveSince;
  if (!m || liveSince === null) return null;
  // stations and cities are armistice zones; this stays on this PC
  return watch.next(m, service.carried, { gapS: getTelemetrySettings().locationAskGap, liveSince, inTown: snapshot(now)?.where?.armistice === true }, now);
}

/** For the route box: is a position on its way, and what is in the way of it. */
export function positionOnItsWay(now: number): { fetching: boolean; auto?: string } {
  const s = situation(now);
  if (!s || !auto?.willAsk(s.situation, s.fixAt)) return { fetching: !!auto?.asking };
  return { fetching: auto.asking || (s.arrivedAt !== null && now - s.arrivedAt < ARRIVAL_MS && !auto.inTheWay), auto: auto.inTheWay };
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
    gameRunning: isGameRunning,
    situation,
    moment,
    readClipboard: () => readOpenText(clipboard, win),
    saveClipboard: () => saveClipboard(clipboard, win),
    clipboardPrivate: () => win.clipboardPrivate(),
    clipboardEmpty: () => clipboardEmpty(clipboard, win),
    clipboardKinds: () => win.clipboardFormatNames()?.join(', ') ?? '',
    take: (p, at) => service.take(p, at),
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

function source(): Source {
  const position = service.position();
  const carry = service.carried;
  if (!position || !carry) return null;
  const m = motion(Date.now());
  return { position, point: carry.point, heading: m?.heading ?? null, speed: m?.speed ?? null, aboard: !!m?.aboard, climb: carry.climb, course: carry.course, drift: carry.drift };
}

function registerIpc(): void {
  ipcMain.handle('location:auto', () => ({ available: !!winKeys(), status: autoStatus }));
}

const ship = new ShipWatch();

function momentFacts(now: number): MomentFacts {
  const names = snapshot(now)?.where?.path.map((x) => x.name) ?? [];
  const system = systemNow(now);
  return { now, position: service.position(), point: service.carried?.point ?? null, site: siteNamed(names, system), system };
}
/** Only from the running game (when it closes, telemetry reports the ship as left too), and only while shared. */
const notes = () => streaming() && isGameRunning() && getTelemetrySettings().telemetryShare;
const note = (moment: Moment | null) => void (moment && notes() && sendMoment(moment));

/**
 * Own death and leaving the ship, for the private markers on the map (the website's switch decides whether they are
 * kept).
 */
function noteEvent(event: { type: string; at: string; vehicle?: { className?: string | null } }): void {
  if (!notes()) return;
  const now = Date.now();
  const name = event.vehicle?.className ?? (event as { data?: { className?: string } }).data?.className ?? '';
  if (event.type === 'player_dead') note(momentOf(event, momentFacts(now)));
  else if (event.type === 'vehicle_exited') ship.left(Date.parse(event.at));
  else if (event.type === 'vehicle_entered') note(ship.entered(name, now));
}

/** How the ship is while the player sits in it; and whether they have now been out of it long enough. */
function watchShip(now: number): void {
  if (!notes()) return ship.clear();
  const m = motion(now);
  const name = getTelemetryService()?.state.self(now).ship?.className;
  if (m?.aboard && name) ship.seated(name, !m.quantum && (m.landed || (m.speed != null && m.speed < 1)), momentFacts(now));
  note(ship.tick(now));
}

export function initLocation(): void {
  registerIpc();
  getTelemetryService()?.on('status', (status: string) => {
    if (status === 'streaming') watchGame('location');
    else unwatchGame('location');
  });
  getTelemetryService()?.on('event', (e: { type: string; at: string; vehicle?: { className?: string | null } }) => {
    if (FIGHT.has(e.type)) lastFightAt = Date.now();
    noteEvent(e);
  });
  service.start();
  onOwnShipLost((name) => note(ship.destroyed(name, Date.now())));
  initRoute(winKeys());
  // the same switches as the map's place and jumps; who sees it is the server's rules
  sendTimer = setInterval(() => (watchShip(Date.now()), sender.tick(source(), streaming() && sharesPosition(), Date.now(), gone())), 500);
  const win = winKeys();
  if (!win) return;
  auto = autoAsk(win);
  autoTimer = setInterval(() => {
    const settings = getTelemetrySettings();
    // with reading positions switched off altogether the own key is not looked at either
    const vk = settings.locationFromClipboard ? settings.locationAskKey : 0;
    const down = !!vk && win.down(vk);
    if (down && !keyDown && isGameWindow(win.foreground())) auto?.askOnce();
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
export const getLivePosition = (): LivePosition | null => service.position();
