/**
 * The route from the website's Map page, held for the step line under the compass. Only our own map page may set or
 * read it (the main window's and the pop-out's, top frame at <our site>/map). It stays on this PC.
 */
import { ipcMain } from 'electron';
import { RouteHolder, type RouteInput, type RouteView } from '../../../shared/location/route';
import { bodyById, pointOf } from '../../../shared/location/geo';
import { getSavedRoute, getTelemetrySettings, setSavedRoute } from '../config-manager';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { siteFrame } from '../main-view';
import { mapWindowContents } from '../map-window';
import { isMapPage } from '../site-guard';
import { getLivePosition, getCarried } from './location-manager';
import { motionOf } from './motion';
import { isGameWindow, type WinKeys } from './win-keys';

const TICK_MS = 100;

const holder = new RouteHolder();
let timer: NodeJS.Timeout | null = null;
let view: RouteView | null = null;
let told = '';
let saved = '';
let keyDown = false;

/** What the compass window draws; null = no route. */
export const getRouteView = (): RouteView | null => view;

function mapFrames(): Electron.WebFrameMain[] {
  return [siteFrame(), mapWindowContents()?.mainFrame ?? null].filter((f): f is Electron.WebFrameMain => !!f && isMapPage(f.url));
}
const fromMap = (f: Electron.WebFrameMain | null) => !!f && f.parent === null && mapFrames().some((m) => m.processId === f.processId && m.routingId === f.routingId);

function input(now: number): RouteInput {
  const s = getTelemetryService();
  const snap = s?.local.snapshot(now);
  const path = snap?.where?.path ?? [];
  const root = path[0]?.id?.toLowerCase() ?? '';
  const phase = snap?.quantum?.phase;
  const position = getLivePosition();
  const carry = getCarried();
  const body = position?.bodyId ? bodyById(position.bodyId) : null;
  return {
    now,
    telemetry: s?.status === 'streaming',
    system: ['stanton', 'pyro', 'nyx'].find((n) => root.includes(n)) ?? null,
    path: path.flatMap((p) => [p.id, p.name]).filter(Boolean),
    jump: { phase: phase === 'travelling' ? 'travelling' : phase === 'aligning' ? 'aligning' : 'idle', distance: snap?.trip?.distance ?? null, eta: snap?.trip?.eta ?? null, spool: snap?.quantum?.spool ?? 0 },
    me: position && carry ? { system: position.system, bodyId: position.bodyId, lat: position.lat, lon: position.lon, height: position.height, point: body ? pointOf(body, position, now) : carry.point, error: position.error, estimate: position.estimate, fixAt: position.fixAt } : null,
    speed: s ? (motionOf(s.state, now, false)?.speed ?? null) : null,
  };
}

/** The page hears which step it is, when that changes. */
function tell(): void {
  const run = holder.run;
  // stale: the map says "last known" too, not a frozen exact number
  const state = run ? { v: 1, id: run.route.id, rev: run.route.rev, step: run.index, status: run.status, ...(view?.stage === 'lost' ? { stale: true } : {}) } : null;
  const json = JSON.stringify(state);
  if (json === told) return;
  // gone: told once as ended, so the page forgets it too
  const gone = !state && told && told !== 'null' ? { ...JSON.parse(told), status: 'ended' } : null;
  told = json;
  for (const f of mapFrames()) if (state || gone) f.send('voidlog-map:route-state', state ?? gone);
}

function keep(): void {
  const run = holder.run;
  const next = run && run.status === 'running' && run.route.target.kind !== 'person' ? { route: run.route, step: run.index } : null;
  const json = JSON.stringify(next);
  if (json === saved) return;
  saved = json;
  setSavedRoute(next);
}

function tick(win: WinKeys | null): void {
  const now = Date.now();
  const vk = getTelemetrySettings().routeNextKey;
  const down = !!vk && !!win?.down(vk);
  if (down && !keyDown && isGameWindow(win!.foreground())) holder.run?.next(now);
  keyDown = down;
  const i = holder.run ? input(now) : null;
  if (i) holder.run!.advance(i);
  holder.tick(now);
  view = i && holder.run ? holder.run.view(i) : null;
  keep();
  tell();
  if (!holder.run) stopTicking();
}

let keys: WinKeys | null = null;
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
  if (kept) holder.restore(kept.route, kept.step, Date.now());
  if (holder.run) startTicking();
  ipcMain.on('voidlog-map:route-set', (e, route: unknown, why: unknown) => {
    if (!fromMap(e.senderFrame) || !holder.set(route, Date.now(), why)) return;
    if (holder.run) startTicking();
    else tick(keys); // ended by the page: forgotten at once
  });
  ipcMain.handle('voidlog-map:route-current', (e) => {
    const run = holder.run;
    return fromMap(e.senderFrame) && run?.status === 'running' ? { ...run.route, step: run.index } : null;
  });
}

export function stopRoute(): void {
  stopTicking();
}
