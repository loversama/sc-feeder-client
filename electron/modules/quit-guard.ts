/**
 * The one place that knows a quit has begun. From then on no window may appear: will-quit comes only once every
 * window is gone, so a timer that opens its window again keeps the app running for good (and an update waiting).
 */
import { app, autoUpdater, BrowserWindow } from 'electron';

let quitting = false;

/** For timers and listeners that open windows: do nothing once this is true. */
export const quitStarted = (): boolean => quitting;

export function initQuitGuard(stops: (() => void)[] = []): void {
  const begin = () => {
    if (quitting) return;
    quitting = true;
    for (const stop of stops) {
      try {
        stop();
      } catch (err) {
        console.error('A part did not stop for the quit:', err);
      }
    }
  };
  app.on('before-quit', begin);
  // the system's own updater (macOS) closes the windows before before-quit
  autoUpdater.on('before-quit-for-update', begin);
  // whoever opens one all the same: gone again, after the caller has finished setting it up
  app.on('browser-window-created', (_e, w: BrowserWindow) => {
    if (quitting) setImmediate(() => !w.isDestroyed() && w.destroy());
  });
}
