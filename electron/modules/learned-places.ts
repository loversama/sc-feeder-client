/**
 * Learned places in the app (shared/places/learned.ts): the main process loads the last saved copy, asks the server
 * at start and every 6 hours (ETag, so an unchanged list costs a 304), and adds the places to its resolver. Windows
 * ask for the same copy with 'get-learned-places' at start (src/utils/learned-places.ts). Public data, no sign-in.
 */
import { app, ipcMain } from 'electron';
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
  const saved = loader.loadSaved();
  // a window that asks before the saved copy is read waits for it (a local file: milliseconds)
  ipcMain.handle('get-learned-places', async () => { await saved; return loader.current(); });
  const run = () => loader.refresh().then((r) => logger.info(MODULE_NAME, `Learned places: ${r} (${loader.current()?.places.length ?? 0} places)`));
  void saved.then(run);
  setInterval(run, EVERY_MS).unref?.();
}
