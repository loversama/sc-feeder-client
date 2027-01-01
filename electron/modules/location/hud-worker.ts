/**
 * The thread that looks at the corner of the game's picture and reads it, so that the search for the text (up to a
 * second the first time) never holds up the app. Only the numbers leave it: the picture and the lines of text stay.
 */
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';
import { readCamera, readHud, type Known, type Picture } from '../../../shared/location/hud-read';
import { loadGrab } from './hud-grab';

const screen = loadGrab(createRequire(import.meta.url)('koffi'));

/** `cam`: the corner of a picture the body cam has just taken, and the size of the whole picture it is from. */
/** `camera`: only the camera's direction is wanted. */
export type Ask = { id: number; camera?: boolean; known: Known | null; hwnd: number; cam: (Picture & { full: [number, number]; at: number }) | null };

/** `at`: when the picture was taken, not when it was read. */
const numbers = (picture: Picture, known: Known | null, at: number) => {
  const { root, sure, loose, zones, camDir, cells, lines } = readHud(picture, known);
  return { root, sure, loose, zones, camDir, cells, text: lines.length > 0, at };
};

function look({ known, hwnd, cam, camera }: Ask) {
  // minimised or gone
  if (!hwnd || (screen.front() !== hwnd && !screen.shown(hwnd))) return 'away';
  if (camera) {
    const at = Date.now(), picture = known && screen.grab(hwnd);
    return picture && typeof picture === 'object' ? { root: null, zones: [], camDir: readCamera(picture, known!), cells: known, at } : null;
  }
  // the body cam's picture, when it is the window at its own size and the known rows read in it (it is a video's
  // picture, softer than the screen's, and no wider than the usual corner): then no copy of our own is made
  const inside = cam && known && screen.size(hwnd);
  if (cam && inside && Math.abs(cam.full[0] - inside.width) <= 2 && Math.abs(cam.full[1] - inside.height) <= 2) {
    const read = numbers(cam, { ...known!, only: true }, cam.at);
    if (read.root && read.sure) return read;
  }
  const at = Date.now();
  const picture = screen.grab(hwnd);
  return picture && typeof picture === 'object' ? numbers(picture, known, at) : picture;
}

parentPort!.on('message', (ask: Ask) => {
  try {
    parentPort!.postMessage({ id: ask.id, result: look(ask) });
  } catch (err) {
    parentPort!.postMessage({ id: ask.id, error: (err as Error).message });
  }
});
