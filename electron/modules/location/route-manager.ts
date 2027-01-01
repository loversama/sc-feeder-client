/**
 * The route from the website's Map page, held for the step line under the compass. Only our own map page may set or
 * read it (the main window's and the pop-out's, top frame at <our site>/map), and a display on this PC that the player
 * has allowed to (display/acts.ts). It stays on this PC.
 */
import { ipcMain } from 'electron';
import { RouteHolder, pointAt, tickDue, type Route, type RouteInput, type RouteView } from '../../../shared/location/route';
import { bodyById, placeHeight, pointOf, type Vec } from '../../../shared/location/geo';
import { getSavedRoute, getTelemetrySettings, setSavedRoute } from '../config-manager';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { isGameRunning } from '../game-state';
import { siteFrame } from '../main-view';
import { mapWindowContents } from '../map-window';
import { isMapPage } from '../site-guard';
import { positionOnItsWay, getLivePosition, getCarried, askForRoute, keysInTheWay, keysLine, overdueWhy } from './location-manager';
import { jumpLine } from './jump-estimate';
import { jumpWords, type KnownTarget } from '../../../shared/location/jump-target';
import { cutName } from '../../../shared/location/compass';
import { LET_GO } from './auto-ask';
import * as logger from '../logger';
import { RouteKey } from './route-key';
import { motionOf } from './motion';
import { isGameWindow, type WinKeys } from './win-keys';

const TICK_MS = 100;
/** The time of the last progress is stored this coarsely: a running game must not rewrite the settings all the time. */
const AT_STEP_MS = 5 * 60_000;

const holder = new RouteHolder();
let timer: NodeJS.Timeout | null = null;
let view: RouteView | null = null;
let told = '';
let saved = '';
let keyDown = false;
const key = new RouteKey(askForRoute, (line) => logger.info('Route', line));
let lastTick = 0;

/** What the compass window draws; null = no route. */
export const getRouteView = (): RouteView | null => view;

/** Where the current step ends (off the route: the target), as a point in your system, for the compass in space. */
export function routeAim(now: number): Vec | null {
  const run = holder.run;
  if (run?.status !== 'running' || !view || !['set', 'spooling', 'aligning', 'go', 'off'].includes(view.stage)) return null;
  const step = run.route.steps[view.step];
  if (view.stage !== 'off' && step.kind === 'climb') return null;
  const spot = view.stage === 'off' ? run.route.target : step.to;
  return spot.system === getLivePosition()?.system ? pointAt(spot, now) : null;
}

export const routeRunning = (): boolean => holder.run?.status === 'running';

/** Where the current leg's quantum jump goes, when that is a spot on a body: the jump estimate looks there first. */
export function routeJumpTarget(): KnownTarget | null {
  const run = holder.run;
  const step = run?.status === 'running' && view ? run.route.steps[view.step] : null;
  const to = step?.kind === 'quantum' ? step.to : null;
  if (!to?.body || to.lat === undefined || to.lon === undefined) return null;
  return { name: to.name, bodyId: to.body, lat: to.lat, lon: to.lon, height: to.alt ?? placeHeight(to.place) ?? 0, by: 'route' };
}

/** Since when the route says it has no position. */
let lostSince: number | null = null;
/** A reading newer than this is wanted by the route: since its step began, or since it has had no position. */
export const routeNeedsReading = (): number | null => (holder.run?.status === 'running' ? (lostSince ?? holder.run.doubtSince) : null);

function mapFrames(): Electron.WebFrameMain[] {
  return [siteFrame(), mapWindowContents()?.mainFrame ?? null].filter((f): f is Electron.WebFrameMain => !!f && isMapPage(f.url));
}
export const fromMap = (f: Electron.WebFrameMain | null) => !!f && f.parent === null && mapFrames().some((m) => m.processId === f.processId && m.routingId === f.routingId);

function input(now: number): RouteInput {
  const s = getTelemetryService();
  const snap = s?.local.snapshot(now);
  const path = snap?.where?.path ?? [];
  const root = path[0]?.id?.toLowerCase() ?? '';
  const phase = snap?.quantum?.phase;
  const position = getLivePosition();
  const carry = getCarried();
  const motion = s ? motionOf(s.state, now, false) : null;
  const body = position?.bodyId ? bodyById(position.bodyId) : null;
  return {
    now,
    telemetry: s?.status === 'streaming',
    system: ['stanton', 'pyro', 'nyx'].find((n) => root.includes(n)) ?? null,
    path: path.flatMap((p) => [p.id, p.name]).filter(Boolean),
    jump: { phase: phase === 'travelling' ? 'travelling' : phase === 'aligning' ? 'aligning' : 'idle', distance: snap?.trip?.distance ?? null, eta: snap?.trip?.eta ?? null, spool: snap?.quantum?.spool ?? 0, trip: snap?.trip ?? null },
    me: position && carry ? { system: position.system || (['stanton', 'pyro', 'nyx'].find((n) => root.includes(n)) ?? ''), bodyId: position.bodyId, lat: position.lat, lon: position.lon, height: position.height, point: body ? pointOf(body, position, now) : carry.point, error: carry.error, estimate: position.estimate, fixAt: position.fixAt } : null,
    speed: motion?.speed ?? null,
    foot: !!motion && !motion.aboard,
    landed: !!motion?.landed,
    above: motion?.above ?? null,
    ...positionOnItsWay(now),
  };
}

/** The page hears which step it is, when that changes. */
function tell(): void {
  const run = holder.run;
  // stale: the map says "last known" too, not a frozen exact number
  const state = run ? { v: 1, id: run.route.id, rev: run.route.rev, step: run.index, status: run.status, ...(view?.stage === 'lost' || view?.waiting || view?.unanswered ? { stale: true } : {}) } : null;
  const json = JSON.stringify(state);
  if (json === told) return;
  // gone: told once as ended, so the page forgets it too
  const gone = !state && told && told !== 'null' ? { ...JSON.parse(told), status: 'ended' } : null;
  told = json;
  for (const f of mapFrames()) if (state || gone) f.send('voidlog-map:route-state', state ?? gone);
}

function keep(): void {
  const run = holder.run;
  const next = run && run.status === 'running' && run.route.target.kind !== 'person' ? { route: run.route, step: run.index, at: Math.floor(holder.at / AT_STEP_MS) * AT_STEP_MS } : null;
  const json = JSON.stringify(next);
  if (json === saved) return;
  saved = json;
  setSavedRoute(next);
}

function tick(win: WinKeys | null): void {
  const now = Date.now();
  const running = isGameRunning();
  if (!tickDue(now, lastTick, running)) return;
  lastTick = now;
  // no game, no key to look at
  const vk = running ? getTelemetrySettings().routeNextKey : 0;
  const down = !!vk && !!win?.down(vk);
  if (down && !keyDown && holder.run && isGameWindow(win!.foreground())) key.press(holder.run, view, now, vk === getTelemetrySettings().locationAskKey);
  keyDown = down;
  const i = holder.run ? input(now) : null;
  if (i) holder.run!.advance(i);
  key.tick(holder.run, i?.me?.fixAt ?? null, now);
  holder.tick(now, running);
  view = i && holder.run ? holder.run.view(i) : null;
  if (view) view.note = keysInTheWay() ? LET_GO : key.waiting ? 'Checking your position' : undefined;
  if (view) view.why = keysLine(Date.now()) ?? (overdueWhy() || undefined);
  // while a jump goes somewhere else than asked, or somewhere that can be worked out, the box says where
  const jump = view?.stage === 'go' ? jumpLine(now) : null;
  if (view && jump) view.say = jumpWords(jump.to.map((t) => cutName(t.name, 28)), jump.marker, jump.near);
  lostSince = view?.stage === 'lost' || view?.waiting || view?.unanswered ? (lostSince ?? now) : null;
  keep();
  tell();
  if (!holder.run) stopTicking();
}

let keys: WinKeys | null = null;
/** The page's own word is acted on at once, whether the game runs or not. */
function tickNow(): void {
  lastTick = 0;
  tick(keys);
}
function startTicking(): void {
  timer ??= setInterval(() => tick(keys), TICK_MS);
}
function stopTicking(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

export function initRoute(win: WinKeys | null): void {
  keys = win;
  const kept = getSavedRoute();
  if (kept) holder.restore(kept.route, kept.step, kept.at, Date.now());
  if (holder.run) startTicking();
  else if (kept) setSavedRoute(null); // too old or no longer readable
  ipcMain.on('voidlog-map:route-set', (e, route: unknown, why: unknown) => {
    if (!fromMap(e.senderFrame) || !holder.set(route, Date.now(), why)) return;
    if (holder.run) startTicking();
    tickNow(); // also the end: forgotten at once
  });
  ipcMain.handle('voidlog-map:route-current', (e) => {
    const run = holder.run;
    return fromMap(e.senderFrame) && run?.status === 'running' ? { ...run.route, step: run.index } : null;
  });
}

/** For a display that may act. Somebody else's place is not told: with a route to a person there is none to see. */
export function routeForDisplay(): { route: Route; step: number; status: string } | null {
  const run = holder.run;
  return run && run.route.target.kind !== 'person' ? { route: run.route, step: run.index, status: run.status } : null;
}

export function setRouteFromDisplay(raw: unknown): ReturnType<RouteHolder['setFromDisplay']> {
  const before = holder.run?.route.id;
  const did = holder.setFromDisplay(raw, Date.now());
  if (did !== 'ok') return did;
  // an open map page says its own route again every 20 seconds: it has to hear that this one is over
  if (holder.run && before && before !== holder.run.route.id) for (const f of mapFrames()) f.send('voidlog-map:route-state', { v: 1, id: before, status: 'ended' });
  if (holder.run) startTicking();
  tickNow();
  return 'ok';
}

export function stopRoute(): void {
  stopTicking();
}
