/** Opens the windows that were open when the app last ended, each showing what it showed. */
import * as logger from './logger';
import { getInitializedEventStore } from './event-store-manager';
import { openMainView } from './main-view';
import { openTelemetry, openTelemetryPopout, savedPerson } from './telemetry/page-ipc';
import { createEventDetailsWindow, createSettingsWindow } from './window-manager';
import { getCurrentUsername } from './log-parser';
import { forgetOpen, shownIn, wasOpen } from './window-places';
import { openMapWindow } from './map-window';
import { isMainSection, safeSitePath } from '../../shared/main-view';

const MODULE_NAME = 'WindowReopen';

export function reopenWindows(): void {
  const open: Array<[Parameters<typeof wasOpen>[0], () => unknown]> = [
    ['main', () => {
      const s = shownIn('main');
      if (s.section === 'telemetry') return openTelemetry(savedPerson('main'));
      return openMainView(isMainSection(s.section) ? s.section : 'profile', { path: safeSitePath(s.path) ?? undefined });
    }],
    ['telemetry', () => openTelemetryPopout()],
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
