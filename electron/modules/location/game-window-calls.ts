/**
 * The Windows calls behind game-window.ts, for any window: where its picture is and whether it can be seen. No
 * Electron import, so that they can be tried on a stand-in window (test/location/window-calls.ts).
 */
import type { Rect } from './compass-place';

/** `area`: the picture's place in screen pixels. `hidden`: minimised or not visible. */
export type GameWindow = { hidden: true } | { hidden: false; area: Rect };

/** Null: there is no such window, or it says nothing useful. */
export function windowCalls(koffi: any): (hwnd: number) => GameWindow | null {
  const user32 = koffi.load('user32.dll');
  koffi.struct('GW_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('GW_POINT', { x: 'int32_t', y: 'int32_t' });
  const IsWindow = user32.func('int __stdcall IsWindow(uintptr_t hWnd)');
  const IsIconic = user32.func('int __stdcall IsIconic(uintptr_t hWnd)');
  const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(uintptr_t hWnd)');
  const GetClientRect = user32.func('int __stdcall GetClientRect(uintptr_t hWnd, _Out_ GW_RECT *rect)');
  const ClientToScreen = user32.func('int __stdcall ClientToScreen(uintptr_t hWnd, _Inout_ GW_POINT *point)');
  return (hwnd) => {
    if (!IsWindow(hwnd)) return null;
    if (IsIconic(hwnd) || !IsWindowVisible(hwnd)) return { hidden: true };
    const r = { left: 0, top: 0, right: 0, bottom: 0 };
    const at = { x: 0, y: 0 };
    if (!GetClientRect(hwnd, r) || !ClientToScreen(hwnd, at) || r.right <= 0 || r.bottom <= 0) return null;
    return { hidden: false, area: { x: at.x, y: at.y, width: r.right, height: r.bottom } };
  };
}
