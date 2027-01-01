/**
 * The compass at the top of the game: a transparent, click-through window like the party overlay. Shown while the
 * player is in the game and the switch is on: the strip turned by the ship's nose or the way walked, else resting
 * with a short list of the people whose position is known under it.
 */
import { app, BrowserWindow, screen } from 'electron';
import path from 'node:path';
import * as logger from '../logger';
import { getPreloadPath } from '../window-manager';
import { getPartyOverlaySettings, getTelemetrySettings } from '../config-manager';
import { keep, retire } from '../overlay/overlay-close';
import { isGameRunning } from '../game-state';
import { compassArea, compassBounds, type Rect } from './compass-place';
import { gameWindow, type GameWindow } from './game-window';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { STRIP_PX, type CompassState } from '../../../shared/location/compass';
import { Calm, NearPlaces, StripGate, compassFrame, compassMay, compassState, Heading, peopleOf, type OtherPosition, type Reading, type RosterSource } from './compass-state';
import { myMarkers } from './own-markers';
import type { OwnMarker } from '../../../shared/location/own-markers';
import { bodyById, placesNear, type NearPlace, type Vec } from '../../../shared/location/geo';
import type { LivePosition } from '../../../shared/location/carry';
import { getPartyOverlayFeed } from '../overlay/party-overlay-window';
import type { OverlayRoster } from '../../../shared/overlay/overlay-resolve';
import { getCamera, getCarried, getLivePosition, getViewDirection, keysLine, watchCamera } from './location-manager';
import { motionOf } from './motion';
import { missionGoals } from './mission-goals';
import { getRouteView, routeAim } from './route-manager';
import { aimBox, courseOf, LIST_FRESH_MS, skyMarks, SpaceMarks, SpaceView, type SpaceDirection } from './compass-space';
import type { Said } from '../../../shared/location/space';
import { defaultPlaces, highUp, nearPlanet, placesFrom, planetOf, spacePlaces, type SpacePlace } from '../../../shared/location/space-places';
import { boxState } from '../../../shared/location/route-words';
import { keyName } from '../../../shared/location/keys';

const MODULE_NAME = 'Compass';
const WIDTH = STRIP_PX;
/** Room for the strip and the list under it: one size on foot and in the ship, so nothing jumps. */
const HEIGHT = 170;
/** With the step box. */
const ROUTE_HEIGHT = 250;
/** The box's way out; the window is not hidden before it is done. */
const GOING_MS = 450;
const TICK_MS = 100;

let win: BrowserWindow | null = null;
let timer: NodeJS.Timeout | null = null;
let last = '';
let routed = false;
const calm = new Calm();
const gate = new StripGate();
const direction = new Heading();
const nearby = new NearPlaces();
const spaceView = new SpaceView();
const spaceMarks = new SpaceMarks();
const spaceNear = new NearPlaces();
/** The planet one is near out in space, and whether one is high over a planet or moon: both held a little. */
let planetNear: string | null = null;
let high = false;
/** The view of this look in open space, and what was last said of the route's next step. */
let spaceNow: { d: SpaceDirection; point: Vec } | null = null;
let aimed: Said | undefined;
/** The screen reading has given a direction since the game started. */
let screenRead = false;
/** The strip was drawn at the last look. */
let stripDrawn = false;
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

/** The game's picture in the desktop's scaled coordinates, which differ from screen to screen. */
const scaled = (game: GameWindow | null): Rect | null => (game && !game.hidden ? screen.screenToDipRect(null, game.area) : null);

function place(game: GameWindow | null) {
  const area = compassArea(screen.getAllDisplays(), screen.getPrimaryDisplay(), getPartyOverlaySettings().partyOverlayDisplayId, scaled(game));
  return compassBounds(area, WIDTH, routed ? ROUTE_HEIGHT : HEIGHT);
}

/** Where the window was last put. */
let placed = '';
function move(w: BrowserWindow, to: Rect): void {
  const { x, y, width, height } = to;
  placed = JSON.stringify(to);
  w.setBounds({ x, y, width, height });
  // onto a screen with another scaling the first call sizes by the old one
  w.setBounds({ x, y, width, height });
}

/** The listed places to show, on the planet or moon one is on. */
function placesFor(me: LivePosition | null): NearPlace[] {
  const body = me?.bodyId ? bodyById(me.bodyId) : null;
  return body ? nearby.next(placesNear(body, me!), getTelemetrySettings().compassPlaces) : [];
}

/** The last real /showlocation; a named site the game mentions is not one. */
function lastReading(): Reading | null {
  const c = getCarried();
  return c && c.readAt !== null && c.readAt === c.fixAt ? { at: c.readAt, bodyId: c.bodyId, lat: c.from.lat, lon: c.from.lon, height: c.height ?? undefined } : null;
}

function createWindow(): BrowserWindow {
  const w = new BrowserWindow({
    ...place(null), // moved to the game's screen before it is shown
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
  w.on('closed', () => {
    if (win === w) win = null;
  });
  return w;
}

/** Your own markers for the compass; the one a route goes to has its ring already. */
function ownFor(now: number, routed: string | undefined): OwnMarker[] {
  if (!getTelemetrySettings().compassMarkers) return [];
  return myMarkers(now).filter((m) => m.name.toLowerCase() !== routed?.toLowerCase());
}

/** The nearest stations, as many as the player's choice says; not the route's own. */
function stationList(point: Vec, places: SpacePlace[], routed: string | undefined) {
  const all = placesFrom(point, places.filter((p) => p.kind === 'station')).filter((p) => p.name.toLowerCase() !== routed?.toLowerCase());
  // the same rule that keeps two of about one distance from taking turns on a planet
  const kept = spaceNear.next(all.map((p) => ({ id: p.id, name: p.name, distance: p.distance, bearing: 0 })), getTelemetrySettings().compassPlaces);
  return kept.flatMap((k) => all.find((p) => p.id === k.id) ?? []);
}

/**
 * In open space: the marks as the camera sees them, or on the way of movement; with neither, names and distances alone
 * while the position is young. Null where there is nothing of that.
 */
function spaceState(me: LivePosition, speed: number | null, routed: string | undefined, now: number) {
  const c = getCarried();
  if (!c) return null;
  const d = spaceView.next(getCamera(), courseOf(c, speed, now), c.point, now);
  if (d) spaceNow = { d, point: c.point };
  else if (c.readAt === null || now - c.readAt > LIST_FRESH_MS) return null;
  const places = spacePlaces(me.system, now);
  planetNear = nearPlanet(places, c.point, planetNear);
  return spaceMarks.next(d, me, c.point, people(now), missionGoals(), ownFor(now, routed), now, stationList(c.point, places, routed), defaultPlaces(places, planetNear, null, routed));
}

/** High over a planet or moon: its moons and the gates, and the nearest stations, in place of what is on the ground. */
function skyFor(me: LivePosition | null, point: Vec | null, routed: string | undefined, now: number) {
  high = !!me?.bodyId && highUp(me.bodyId, me.height, high);
  if (!high || !point) return null;
  const places = spacePlaces(me!.system, now);
  const sky = defaultPlaces(places, planetOf(me!.bodyId!), me!.bodyId, routed);
  return skyMarks(me!, point, [...sky, ...stationList(point, places, routed)], now);
}

/** The route's box in open space. */
function aimRoute(route: ReturnType<typeof boxState>, now: number) {
  const to = spaceNow && routeAim(now);
  if (!to) return route;
  const aim = aimBox(route, spaceNow!.d, spaceNow!.point, to, aimed);
  aimed = aim.said;
  return aim.route;
}

function tick(): void {
  const on = getTelemetrySettings().compassOverlay;
  const running = isGameRunning();
  const view = running ? getRouteView() : null;
  // a route keeps its box also with the compass switched off
  if (!on && !view && !routed) {
    if (win && !win.isDestroyed()) {
      // the window may be used again: it must not come back with what it showed before
      if (last) win.webContents.send('compass-state', { ...JSON.parse(last), compass: null, route: null, note: null });
      last = '';
      retire(win); // switched off: no hidden window stays behind
    }
    return;
  }
  const s = getTelemetryService();
  const now = Date.now();
  const streaming = !!s && s.status === 'streaming' && running;
  const motion = streaming ? motionOf(s.state, now, false) : null;
  // null away from planets and moons, where the game's heading stands still (shared/location/heading.ts)
  const heading = motion?.heading ?? null;
  const looking = motion ? getViewDirection()?.heading ?? null : null;
  screenRead = running && (screenRead || looking !== null);
  // minimised or not to be seen: nothing on the screen. Behind another window it stays.
  const game = running ? gameWindow(now) : null;
  let may = false;
  spaceNow = null;
  let openSpace = false;
  let seen: Parameters<typeof compassFrame>[1]['seen'] = null;
  if (on && streaming) {
    const snap = s.local.snapshot(now);
    const moment = { streaming, stage: snap?.game?.stage ?? null, menu: snap?.game?.menu === true, dead: !!s.state.self(now).foot?.dead };
    may = compassMay(moment);
    if (!may) {
      direction.reset();
      gate.reset();
    } else if (motion) {
      const reading = getTelemetrySettings();
      seen = {
        moment, aboard: motion.aboard, heading, quantum: motion.quantum, screen: screenRead && reading.locationFromDisplay && reading.locationFromClipboard,
        draw() {
          const moving = motion.aboard && !motion.landed && (motion.speed ?? 0) >= 1;
          const vehicle = s.state.sections(now).some((x) => x.name === 'vehicle');
          const way = direction.next({ aboard: motion.aboard, nose: heading, reading: lastReading(), now, moving, vehicle, view: looking });
          // the person the route box already names with a distance is not listed again
          const routed = view && way.strip === 'none' ? view.target.toLowerCase() : null;
          const me = getLivePosition();
          openSpace = !!me && !me.bodyId && !motion.quantum;
          const inOpen = openSpace ? spaceState(me!, motion.speed, view?.target, now) : null;
          if (inOpen) return calm.next(inOpen, now);
          const point = getCarried()?.point ?? null;
          const sky = skyFor(me, point, view?.target, now);
          const state = compassState(way, me, point, people(now).filter((p) => p.name.toLowerCase() !== routed), now, missionGoals(), ownFor(now, view?.target), sky ? [] : placesFor(me), sky ?? []);
          return calm.next(way.seen ? { ...state, seen: true } : state, now);
        },
      };
    }
  }
  const compass = compassFrame(gate, { on: on && running, now, seen });
  watchCamera(openSpace);
  if (!openSpace) (spaceView.reset(), spaceMarks.reset(), (aimed = undefined));
  // gone softly: the window stays for the fade
  if (stripDrawn && !compass) hideAt = now + GOING_MS;
  stripDrawn = !!compass;
  const settings = getTelemetrySettings();
  const box = view ? boxState(view, heading ?? looking, keyName(settings.routeNextKey), settings.locationFromClipboard ? keyName(settings.locationAskKey) : '') : null;
  const route = box && aimRoute(box, now);
  if (!route && routed) {
    routed = false;
    // the game is gone: no show of leaving, just gone
    hideAt = running ? now + GOING_MS : 0;
  }
  // without a route the same line stands by the compass (a route's box has it itself)
  const note = on && !view && streaming && may ? keysLine(now) : null;
  if (game?.hidden || (!compass && !route && !note && now >= hideAt)) {
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
    return;
  }
  if (route) routed = true;
  if (!win || win.isDestroyed()) {
    win = createWindow();
    last = '';
  }
  keep(win);
  const to = place(game);
  if (!win.isVisible()) {
    move(win, to);
    win.showInactive();
    win.setAlwaysOnTop(true, 'screen-saver');
    last = '';
  } else if (JSON.stringify(to) !== placed) move(win, to);
  // the page scales itself: a window's zoom factor would carry over to every other window of the app
  const message = { compass, route, note, less: getPartyOverlaySettings().partyOverlayEffects !== 'on', zoom: to.zoom };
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
