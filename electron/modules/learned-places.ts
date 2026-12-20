/**
 * Learned places in the app (shared/places/learned.ts): the main process loads the last saved copy, asks the server
 * at start and every 6 hours (ETag, so an unchanged list costs a 304), and adds the places to its resolver. Windows
 * ask for the same copy with 'get-learned-places' at start and get every newer copy as 'learned-places'
 * (src/utils/learned-places.ts). Public data, no sign-in.
 */
import { app, BrowserWindow, ipcMain } from 'electron';
import { promises as fs } from 'fs';
import * as path from 'path';
import { applyLearnedPlaces } from '../../shared/places/learned';
import { createLearnedLoader } from '../../shared/places/learned-loader';
import * as logger from './logger';
import { SERVER_API_URL } from './server-config';

const MODULE_NAME = 'LearnedPlaces';
const EVERY_MS = 6 * 60 * 60_000;
let started = false;

export function startLearnedPlaces(): void {
  if (started) return;
  started = true;
  const file = path.join(app.getPath('userData'), 'learned-places.json');
  const loader = createLearnedLoader({
    url: `${SERVER_API_URL}/api/places/learned`,
    fetch: (url, init) => fetch(url, { ...init, credentials: 'omit' }),
    read: () => fs.readFile(file, 'utf8').catch(() => null),
    write: (text) => fs.writeFile(file, text, 'utf8'),
    apply: (view) => applyLearnedPlaces(view),
  });
  // open windows (the main window lives all session) get every newer copy too
  const tellWindows = () => {
    const view = loader.current();
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('learned-places', view);
  };
  const saved = loader.loadSaved().then(() => {
    const v = loader.current();
    logger.info(MODULE_NAME, v ? `Learned places: saved copy (${v.places.length} places, ${Object.keys(v.names).length} names)` : 'Learned places: no saved copy');
  });
  // a window that asks before the saved copy is read waits for it (a local file: milliseconds)
  ipcMain.handle('get-learned-places', async (event) => {
    await saved;
    logger.info(MODULE_NAME, `Learned places sent to a window (${event.sender.getURL().split(/[?#]/)[0].split('/').pop() || 'window'})`);
    return loader.current();
  });
  const run = () =>
    loader.refresh().then((r) => {
      logger.info(MODULE_NAME, `Learned places: ${r} (${loader.current()?.places.length ?? 0} places)`);
      if (r === 'new') tellWindows();
    });
  void saved.then(run);
  setInterval(run, EVERY_MS).unref?.();
}
