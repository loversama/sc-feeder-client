/**
 * Where the game's window is and whether it can be seen, by the ordinary Windows calls for any window (koffi). Nothing
 * of the game's process is touched. Unknown elsewhere, and while the window has not been found.
 */
import { createRequire } from 'node:module';
import { findGameWindow } from '../bodycam-manager';
import { hwndFromSourceId } from '../bodycam-window';
import type { Rect } from './compass-place';

/** `area`: the picture's place in screen pixels. `hidden`: minimised or not visible. */
export type GameWindow = { hidden: true } | { hidden: false; area: Rect };

const FIND_EVERY_MS = 10_000;
/** The window's owner is checked again this often. */
const CHECK_AGAIN_MS = 5 * 60_000;

type Ask = (hwnd: number) => GameWindow | null;
let ask: Ask | null = null;
let hwnd = 0;
let soughtAt = -Infinity;
let seeking = false;

function load(): Ask {
  const koffi = createRequire(import.meta.url)('koffi');
  const user32 = koffi.load('user32.dll');
  koffi.struct('GW_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('GW_POINT', { x: 'int32_t', y: 'int32_t' });
  const IsWindow = user32.func('int __stdcall IsWindow(uintptr_t hWnd)');
  const IsIconic = user32.func('int __stdcall IsIconic(uintptr_t hWnd)');
  const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(uintptr_t hWnd)');
  const GetClientRect = user32.func('int __stdcall GetClientRect(uintptr_t hWnd, _Out_ GW_RECT *rect)');
  const ClientToScreen = user32.func('int __stdcall ClientToScreen(uintptr_t hWnd, _Inout_ GW_POINT *point)');
  return (h) => {
    if (!IsWindow(h)) return null;
    if (IsIconic(h) || !IsWindowVisible(h)) return { hidden: true };
    const r = { left: 0, top: 0, right: 0, bottom: 0 };
    const at = { x: 0, y: 0 };
    if (!GetClientRect(h, r) || !ClientToScreen(h, at) || r.right <= 0 || r.bottom <= 0) return null;
    return { hidden: false, area: { x: at.x, y: at.y, width: r.right, height: r.bottom } };
  };
}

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
    const state = hwnd ? (ask ??= load())(hwnd) : null;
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
