/**
 * The thread that looks at the corner of the game's picture and reads it, so that the search for the text (up to a
 * second the first time) never holds up the app. Only the numbers leave it: the picture and the lines of text stay.
 */
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';
import { readHud, type Known, type Picture } from '../../../shared/location/hud-read';
import { loadGrab } from './hud-grab';

const screen = loadGrab(createRequire(import.meta.url)('koffi'));

/** `cam`: the corner of a picture the body cam has just taken, and the size of the whole picture it is from. */
export type Ask = { id: number; known: Known | null; hwnd: number; cam: (Picture & { full: [number, number] }) | null };

const numbers = (picture: Picture, known: Known | null) => {
  const { root, zones, camDir, cells } = readHud(picture, known);
  return { root, zones, camDir, cells };
};

function look({ known, hwnd, cam }: Ask) {
  if (screen.front() !== hwnd) return 'away';
  // the body cam's picture, when it is the window at its own size: then no copy of our own is made
  const inside = cam && screen.size(hwnd);
  if (cam && inside && Math.abs(cam.full[0] - inside.width) <= 2 && Math.abs(cam.full[1] - inside.height) <= 2) return numbers(cam, known);
  const picture = screen.grab(hwnd);
  return picture && typeof picture === 'object' ? numbers(picture, known) : picture;
}

parentPort!.on('message', (ask: Ask) => {
  try {
    parentPort!.postMessage({ id: ask.id, result: look(ask) });
  } catch (err) {
    parentPort!.postMessage({ id: ask.id, error: (err as Error).message });
  }
});
