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
import { PlaceTitleDriver, type Arrival } from '../../../shared/place-title';
import { cancelPlaceTitle, gameInFront, discardPlaceTitle, preparePlaceTitle, registerPlaceTitleWindow, showPlaceTitle } from './place-title-window';

const MODULE_NAME = 'PlaceTitle';
const SAMPLE: Arrival = { id: 'new-babbage', name: 'New Babbage', body: 'microTech', system: 'Stanton', kind: 'arrive' };

export function initPlaceTitle(): void {
  registerPlaceTitleWindow();
  ipcMain.handle('place-title:test', (_e, kind?: unknown) => showPlaceTitle({ ...SAMPLE, kind: kind === 'jump' ? 'jump' : 'arrive', look: getTelemetrySettings().placeTitleLook }, true));

  const service = getTelemetryService();
  if (!service) return;
  const driver = new PlaceTitleDriver(Date.now(), {
    cancel: cancelPlaceTitle,
    show: (title) => {
      const settings = getTelemetrySettings();
      // switched off: the window made ahead for this name goes too
      if (!settings.placeTitle) return discardPlaceTitle();
      if (!gameInFront(Date.now())) return;
      logger.debug(MODULE_NAME, `Showing a place name (${title.kind})`);
      showPlaceTitle({ ...title, look: settings.placeTitleLook });
    },
  });
  service.on('event', (e: { type: string }) => driver.event(e.type, Date.now()));
  service.on('frame', () => {
    const now = Date.now();
    const misl = (service.state.section('vehicle', now)?.state as { annunciators?: { misl?: unknown } } | undefined)?.annunciators?.misl;
    const stage = service.local.snapshot(now).trip?.stage ?? '';
    // out of a jump the name is there at once: its window is made while still under way
    if (stage === 'travelling' && getTelemetrySettings().placeTitle) preparePlaceTitle();
    else if (!getTelemetrySettings().placeTitle || (stage !== 'travelling' && stage !== 'arrived')) discardPlaceTitle();
    driver.frame(now, !!missileLamp(misl), stage, () => {
      const snap = service.local.snapshot(now);
      const foot = service.state.self(now).foot;
      const trip = snap.trip;
      return {
        playing: isGameRunning() && snap.game?.stage === 'In game' && !snap.game.menu,
        down: !!foot?.dead || !!foot?.downed,
        path: snap.where?.path ?? [],
        trip: trip ? { stage: trip.stage, target: trip.target, since: trip.since } : null,
      };
    });
  });
}
