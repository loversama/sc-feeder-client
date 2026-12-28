/**
 * The place's name on screen on arrival: telemetry's readings go to the rules (shared/place-title.ts), the window
 * shows what they let through. All on this PC: nothing about it is sent anywhere.
 */
import { ipcMain } from 'electron';
import * as logger from '../logger';
import { getTelemetrySettings } from '../config-manager';
import { isGameRunning } from '../game-state';
import { getTelemetryService } from '../telemetry/telemetry-manager';
import { missileLamp } from '../../../shared/telemetry/missile';
import { PlaceTitleWatch, type Arrival } from '../../../shared/place-title';
import { cancelPlaceTitle, gameInFront, registerPlaceTitleWindow, showPlaceTitle } from './place-title-window';

const MODULE_NAME = 'PlaceTitle';
const DANGER = new Set(['vehicle_damaged', 'shields_down', 'countermeasure_used', 'low_health']);
const DOWN = new Set(['player_downed', 'player_dead']);
/** The game says down or dead once; its readings catch up within this. */
const DOWN_MS = 20_000;
const SAMPLE: Arrival = { id: 'new-babbage', name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' };

export function initPlaceTitle(): void {
  registerPlaceTitleWindow();
  ipcMain.handle('place-title:test', (_e, kind?: unknown) => showPlaceTitle({ ...SAMPLE, kind: kind === 'jump' ? 'jump' : 'arrive', look: getTelemetrySettings().placeTitleLook }, true));

  const service = getTelemetryService();
  if (!service) return;
  const watch = new PlaceTitleWatch(Date.now());
  let downUntil = 0;
  let readAt = 0;
  service.on('event', (e: { type: string }) => {
    if (DANGER.has(e.type)) watch.danger(Date.now());
    if (DOWN.has(e.type)) downUntil = Date.now() + DOWN_MS;
    if (DANGER.has(e.type) || DOWN.has(e.type)) cancelPlaceTitle();
    if (e.type === 'player_respawn') downUntil = 0;
  });
  service.on('frame', () => {
    const now = Date.now();
    if (now - readAt < 200) return; // several frames a second say the same
    readAt = now;
    const snap = service.local.snapshot(now);
    const foot = service.state.self(now).foot;
    const trip = snap.trip;
    const missile = !!missileLamp((service.state.section('vehicle', now)?.state as { annunciators?: { misl?: unknown } } | undefined)?.annunciators?.misl);
    if (missile) cancelPlaceTitle();
    const title = watch.next({
      now,
      playing: isGameRunning() && snap.game?.stage === 'In game' && !snap.game.menu,
      down: now < downUntil || !!foot?.dead || !!foot?.downed,
      missile,
      path: snap.where?.path ?? [],
      trip: trip ? { stage: trip.stage, target: trip.target, since: trip.since } : null,
    });
    const settings = getTelemetrySettings();
    if (!title || !settings.placeTitle || !gameInFront(now)) return;
    logger.debug(MODULE_NAME, `Showing a place name (${title.kind})`);
    showPlaceTitle({ ...title, look: settings.placeTitleLook });
  });
}
