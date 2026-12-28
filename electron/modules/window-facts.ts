/**
 * Two plain Windows questions about why a window cannot be captured, through koffi: is it minimised, and does a
 * program hold the screen in real full screen. Null elsewhere, or when Windows cannot be asked.
 */
import { createRequire } from 'node:module';
import type { WindowFacts } from './held-capture';

/** SHQueryUserNotificationState's answer for a program that runs in real (exclusive) full screen. */
const RUNNING_D3D_FULL_SCREEN = 3;
let ask: ((hwnd: number) => WindowFacts) | null = null;

function load(): (hwnd: number) => WindowFacts {
  const koffi = createRequire(import.meta.url)('koffi');
  const IsIconic = koffi.load('user32.dll').func('int __stdcall IsIconic(uintptr_t hWnd)');
  const notifications = koffi.load('shell32.dll').func('long __stdcall SHQueryUserNotificationState(_Out_ int *state)');
  return (hwnd) => {
    const state = [0];
    return { minimised: !!hwnd && IsIconic(hwnd) !== 0, fullScreen: notifications(state) === 0 && state[0] === RUNNING_D3D_FULL_SCREEN };
  };
}

export function windowFacts(hwnd: number): WindowFacts | null {
  if (process.platform !== 'win32') return null;
  try {
    return (ask ??= load())(hwnd);
  } catch {
    return null;
  }
}
