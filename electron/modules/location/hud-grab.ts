/**
 * One plain GDI copy of the top right corner of the game's window off the screen, through koffi. Windows only.
 * An ordinary screenshot: from the desktop's own picture at the window's place, so no handle to the game's process,
 * nothing sent to its window, no capture session and no frame round it. Only while that window is in front, checked
 * before and after the copy. No Electron import: it runs on the reading thread (hud-worker.ts). The pixels stay in
 * memory.
 */
import type { Picture } from '../../../shared/location/hud-read';

/** Enough for the game's block at the usual sizes of its text. */
export const CORNER = { width: 820, height: 520 };
/** A large picture may have large text, whose long rows need a wider corner. */
export const cornerWidth = (width: number, height: number) => Math.min(width, Math.max(CORNER.width, Math.min(1200, Math.round(height * 0.55))));
const SRCCOPY = 0x00cc0020;
/** No pixel differs by more than this: one colour, nothing to read. */
const ONE_COLOUR = 2;
/** Nothing darker than this: washed out (a high-range picture squeezed into a normal one). */
const WASHED = 200;

/** `'away'`: the window is not in front. `'unreadable'`: black, one colour or washed out. null: nothing to be had. */
export type Grabbed = Picture | 'away' | 'unreadable' | null;

export function unreadable(data: Uint8Array): boolean {
  let low = 255, high = 0;
  for (const v of data) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return high - low <= ONE_COLOUR || low > WASHED;
}

/** `inFront`: the test's own window in its place (a build machine does not let a new window come to the front). */
export function loadGrab(koffi: any, inFront?: () => number) {
  const user32 = koffi.load('user32.dll'), gdi32 = koffi.load('gdi32.dll');
  koffi.struct('HUD_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('HUD_POINT', { x: 'int32_t', y: 'int32_t' });
  koffi.struct('HUD_BITMAPINFOHEADER', {
    biSize: 'uint32_t', biWidth: 'int32_t', biHeight: 'int32_t', biPlanes: 'uint16_t', biBitCount: 'uint16_t', biCompression: 'uint32_t',
    biSizeImage: 'uint32_t', biXPelsPerMeter: 'int32_t', biYPelsPerMeter: 'int32_t', biClrUsed: 'uint32_t', biClrImportant: 'uint32_t',
  });

  const GetForegroundWindow = user32.func('uintptr_t __stdcall GetForegroundWindow()');
  const GetClientRect = user32.func('int __stdcall GetClientRect(uintptr_t hWnd, _Out_ HUD_RECT *rect)');
  const ClientToScreen = user32.func('int __stdcall ClientToScreen(uintptr_t hWnd, _Inout_ HUD_POINT *point)');
  const GetDC = user32.func('uintptr_t __stdcall GetDC(uintptr_t hWnd)');
  const ReleaseDC = user32.func('int __stdcall ReleaseDC(uintptr_t hWnd, uintptr_t dc)');
  const CreateCompatibleDC = gdi32.func('uintptr_t __stdcall CreateCompatibleDC(uintptr_t dc)');
  const CreateCompatibleBitmap = gdi32.func('uintptr_t __stdcall CreateCompatibleBitmap(uintptr_t dc, int w, int h)');
  const SelectObject = gdi32.func('uintptr_t __stdcall SelectObject(uintptr_t dc, uintptr_t object)');
  const BitBlt = gdi32.func('int __stdcall BitBlt(uintptr_t to, int x, int y, int w, int h, uintptr_t from, int fx, int fy, uint32_t how)');
  const GetDIBits = gdi32.func('int __stdcall GetDIBits(uintptr_t dc, uintptr_t bitmap, uint32_t start, uint32_t lines, _Out_ uint8_t *bits, HUD_BITMAPINFOHEADER *info, uint32_t usage)');
  const DeleteObject = gdi32.func('int __stdcall DeleteObject(uintptr_t object)');
  const DeleteDC = gdi32.func('int __stdcall DeleteDC(uintptr_t dc)');

  const front = () => Number(inFront ? inFront() : GetForegroundWindow());

  /** The screen's pixels in that rectangle, four bytes each, top row first. Everything taken is given back. */
  function copy(x: number, y: number, w: number, h: number): Buffer | null {
    const screen = GetDC(0);
    if (!screen) return null;
    const dc = CreateCompatibleDC(screen), bitmap = CreateCompatibleBitmap(screen, w, h);
    try {
      if (!dc || !bitmap) return null;
      const before = SelectObject(dc, bitmap);
      const done = BitBlt(dc, 0, 0, w, h, screen, x, y, SRCCOPY);
      SelectObject(dc, before);
      if (!done) return null;
      const bits = Buffer.alloc(w * h * 4);
      const info = { biSize: 40, biWidth: w, biHeight: -h, biPlanes: 1, biBitCount: 32, biCompression: 0, biSizeImage: 0, biXPelsPerMeter: 0, biYPelsPerMeter: 0, biClrUsed: 0, biClrImportant: 0 };
      return GetDIBits(screen, bitmap, 0, h, bits, info, 0) === h ? bits : null;
    } finally {
      if (bitmap) DeleteObject(bitmap);
      if (dc) DeleteDC(dc);
      ReleaseDC(0, screen);
    }
  }

  /** The size of the window's inside, or null. */
  function size(hwnd: number): { width: number; height: number } | null {
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    return GetClientRect(hwnd, rect) ? { width: rect.right, height: rect.bottom } : null;
  }

  function grab(hwnd: number, all = false): Grabbed {
    if (front() !== hwnd) return 'away';
    const inside = size(hwnd), origin = { x: 0, y: 0 };
    if (!inside || !ClientToScreen(hwnd, origin)) return null;
    const width = all ? inside.width : cornerWidth(inside.width, inside.height), height = all ? inside.height : Math.min(CORNER.height, inside.height);
    if (width < 200 || height < 100) return null;
    const bits = copy(origin.x + inside.width - width, origin.y, width, height);
    // another window came to the front meanwhile: its picture is thrown away
    if (front() !== hwnd) return 'away';
    if (!bits) return null;
    // one byte a pixel, the smallest of the three colours
    const data = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = Math.min(bits[j], bits[j + 1], bits[j + 2]);
    return unreadable(data) ? 'unreadable' : { width, height, data };
  }

  /** The whole inside of the window, one byte a pixel: the chat box can stand anywhere. */
  function whole(hwnd: number): Grabbed {
    return grab(hwnd, true);
  }

  return { grab, whole, size, front };
}
