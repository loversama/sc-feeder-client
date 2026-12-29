/**
 * The thread that looks at the corner of the game's picture and reads it, so that the search for the text (up to a
 * second the first time) never holds up the app. Only the numbers leave it: the picture and the lines of text stay.
 */
import { createRequire } from 'node:module';
import { parentPort } from 'node:worker_threads';
import { readHud, type Known, type Picture } from '../../../shared/location/hud-read';
import { loadGrab } from './hud-grab';
import { chatEye, type ChatAsk } from './chat-eye';

const screen = loadGrab(createRequire(import.meta.url)('koffi'));

/** `cam`: the corner of a picture the body cam has just taken, and the size of the whole picture it is from. */
export type Ask = { id: number; known: Known | null; hwnd: number; cam: (Picture & { full: [number, number]; at: number }) | null };

/** `at`: when the picture was taken, not when it was read. */
const numbers = (picture: Picture, known: Known | null, at: number) => {
  const { root, zones, camDir, cells } = readHud(picture, known);
  return { root, zones, camDir, cells, at };
};

function look({ known, hwnd, cam }: Ask) {
  if (!hwnd || screen.front() !== hwnd) return 'away';
  // the body cam's picture, when it is the window at its own size: then no copy of our own is made
  const inside = cam && screen.size(hwnd);
  if (cam && inside && Math.abs(cam.full[0] - inside.width) <= 2 && Math.abs(cam.full[1] - inside.height) <= 2) return numbers(cam, known, cam.at);
  const at = Date.now();
  const picture = screen.grab(hwnd);
  return picture && typeof picture === 'object' ? numbers(picture, known, at) : picture;
}

let chatWindow = 0;
const chat = chatEye(() => {
  const picture = screen.whole(chatWindow);
  return picture;
});

parentPort!.on('message', (ask: Ask | (ChatAsk & { id: number; hwnd: number })) => {
  try {
    if ('chat' in ask) {
      chatWindow = ask.hwnd;
      return parentPort!.postMessage({ id: ask.id, result: chat(ask) });
    }
    parentPort!.postMessage({ id: ask.id, result: look(ask) });
  } catch (err) {
    parentPort!.postMessage({ id: ask.id, error: (err as Error).message });
  }
});
