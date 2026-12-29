/**
 * Where the game's window is and whether it can be seen, by the ordinary Windows calls for any window (koffi). Nothing
 * of the game's process is touched. Unknown elsewhere, and while the window has not been found.
 */
import { createRequire } from 'node:module';
import { findGameWindow } from '../bodycam-manager';
import { hwndFromSourceId } from '../bodycam-window';
import { windowCalls, type GameWindow } from './game-window-calls';

export type { GameWindow };

const FIND_EVERY_MS = 10_000;
/** The window's owner is checked again this often. */
const CHECK_AGAIN_MS = 5 * 60_000;

let ask: ((hwnd: number) => GameWindow | null) | null = null;
let hwnd = 0;
let soughtAt = -Infinity;
let seeking = false;

async function seek(): Promise<void> {
  seeking = true;
  try {
    const found = await findGameWindow();
    // a minimised window is not listed: the one already known stays
    if (found) hwnd = Number(hwndFromSourceId(found.sourceId) || 0);
  } catch {
    // asked again later
  } finally {
    seeking = false;
  }
}

export function gameWindow(now: number): GameWindow | null {
  if (process.platform !== 'win32') return null;
  try {
    const state = hwnd ? (ask ??= windowCalls(createRequire(import.meta.url)('koffi')))(hwnd) : null;
    if (!state) hwnd = 0;
    if (!seeking && now - soughtAt >= (hwnd ? CHECK_AGAIN_MS : FIND_EVERY_MS)) {
      soughtAt = now;
      void seek();
    }
    return state;
  } catch {
    return null;
  }
}
