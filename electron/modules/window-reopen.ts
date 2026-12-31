/** Opens the other windows that were open when the app last ended (the feed and the big window: app-windows.ts). */
import * as logger from './logger';
import { getInitializedEventStore } from './event-store-manager';
import { openTelemetryPopout } from './telemetry/page-ipc';
import { TELEMETRY_SLOTS, telemetryKey } from '../../shared/telemetry/windows';
import { createEventDetailsWindow, createSettingsWindow } from './window-manager';
import { getCurrentUsername } from './log-parser';
import { forgetOpen, shownIn, wasOpen } from './window-places';
import { openMapWindow } from './map-window';

const MODULE_NAME = 'WindowReopen';

export function reopenWindows(): void {
  const open: Array<[Parameters<typeof wasOpen>[0], () => unknown]> = [
    ...TELEMETRY_SLOTS.map((slot): [Parameters<typeof wasOpen>[0], () => unknown] => [telemetryKey(slot), () => openTelemetryPopout({ slot })]),
    // The Map pop-out, at the map address it showed (only /map addresses are kept).
    ['map', () => openMapWindow(shownIn('map').path ?? '/map')],
    ['settings', () => createSettingsWindow()],
    ['eventDetails', () => {
      const id = shownIn('eventDetails').eventId;
      // The event history loads a little after the first window.
      const look = (tries: number): void => {
        const store = getInitializedEventStore();
        const event = id ? store?.getEventById(id) : null;
        if (event) createEventDetailsWindow(event, getCurrentUsername());
        else if (tries > 0) setTimeout(() => look(tries - 1), 1000);
        else {
          logger.info(MODULE_NAME, 'eventDetails: that event is no longer stored');
          forgetOpen('eventDetails');
        }
      };
      look(15);
    }],
  ];
  // Ask first: opening a window changes the answers.
  for (const [key, run] of open.filter(([key]) => wasOpen(key))) {
    try {
      logger.info(MODULE_NAME, `Reopening ${key}`);
      run();
    } catch (err) {
      logger.error(MODULE_NAME, `Could not reopen ${key}:`, err);
    }
  }
}
