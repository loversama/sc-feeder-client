/**
 * The thread that looks at the corner of the game's window and reads it, so that the search for the text (up to a
 * second the first time) never holds up the app. Only the numbers leave it: the picture and the lines of text stay.
 */
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';
import { readHud, type Known } from '../../../shared/location/hud-read';
import { loadGrab } from './hud-grab';

const grab = loadGrab(createRequire(import.meta.url)('koffi'));

parentPort!.on('message', ({ id, known }: { id: number; known: Known | null }) => {
  try {
    const picture = grab();
    if (picture === 'away' || !picture) return parentPort!.postMessage({ id, result: picture });
    const { root, camPos, camDir, cells } = readHud(picture, known);
    parentPort!.postMessage({ id, result: { root, camPos, camDir, cells } });
  } catch (err) {
    parentPort!.postMessage({ id, error: (err as Error).message });
  }
});
