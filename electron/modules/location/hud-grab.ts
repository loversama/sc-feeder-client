/**
 * One plain GDI copy of the top right corner of the game's window off the screen, through koffi. Windows only.
 * An ordinary screenshot: from the desktop's own picture at the window's place, so no handle to the game's process,
 * nothing sent to its window, no capture session and no frame round it. While that window is in front, or can be seen
 * with no other window over the corner (a player looking at the map on a second screen), checked before and after the
 * copy. The whole window is only copied while it is in front. No Electron import: it runs on the reading thread
 * (hud-worker.ts). The pixels stay in memory.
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

/**
 * `'away'`: the window is not there to be seen (for the whole window: not in front). `'covered'`: not in front, and
 * another window lies over what would be copied. `'unreadable'`: black, one colour or washed out. null: nothing to be
 * had.
 */
export type Grabbed = Picture | 'away' | 'covered' | 'unreadable' | null;

type Rect = { left: number; top: number; right: number; bottom: number };
const GW_HWNDPREV = 3;
const GWL_EXSTYLE = -20;
const WS_EX_TRANSPARENT = 0x20;
const WS_EX_LAYERED = 0x80000;
const DWMWA_CLOAKED = 14;
const LWA_ALPHA = 2;
/** More windows than this above the game's: taken as covered. */
const MOST_ABOVE = 1000;

export function unreadable(data: Uint8Array): boolean {
  let low = 255, high = 0;
  for (const v of data) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  return high - low <= ONE_COLOUR || low > WASHED;
}

/** koffi takes a type's name only once. */
const named = new WeakSet<object>();

/** `inFront`: the test's own window in its place (a build machine does not let a new window come to the front). */
export function loadGrab(koffi: any, inFront?: () => number) {
  const user32 = koffi.load('user32.dll'), gdi32 = koffi.load('gdi32.dll');
  if (!named.has(koffi)) {
    named.add(koffi);
    koffi.struct('HUD_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
    koffi.struct('HUD_POINT', { x: 'int32_t', y: 'int32_t' });
    koffi.struct('HUD_BITMAPINFOHEADER', {
      biSize: 'uint32_t', biWidth: 'int32_t', biHeight: 'int32_t', biPlanes: 'uint16_t', biBitCount: 'uint16_t', biCompression: 'uint32_t',
      biSizeImage: 'uint32_t', biXPelsPerMeter: 'int32_t', biYPelsPerMeter: 'int32_t', biClrUsed: 'uint32_t', biClrImportant: 'uint32_t',
    });
  }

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

  const IsWindow = user32.func('int __stdcall IsWindow(uintptr_t hWnd)');
  const IsIconic = user32.func('int __stdcall IsIconic(uintptr_t hWnd)');
  const IsWindowVisible = user32.func('int __stdcall IsWindowVisible(uintptr_t hWnd)');
  const GetWindow = user32.func('uintptr_t __stdcall GetWindow(uintptr_t hWnd, uint32_t which)');
  const GetWindowRect = user32.func('int __stdcall GetWindowRect(uintptr_t hWnd, _Out_ HUD_RECT *rect)');
  const GetWindowLongW = user32.func('int32_t __stdcall GetWindowLongW(uintptr_t hWnd, int index)');
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hWnd, _Out_ uint32_t *pid)');
  const GetLayeredWindowAttributes = user32.func('int __stdcall GetLayeredWindowAttributes(uintptr_t hWnd, _Out_ uint32_t *key, _Out_ uint8_t *alpha, _Out_ uint32_t *flags)');
  const DwmGetWindowAttribute = koffi.load('dwmapi.dll').func('int __stdcall DwmGetWindowAttribute(uintptr_t hWnd, uint32_t what, _Out_ uint32_t *value, uint32_t size)');

  const front = () => Number(inFront ? inFront() : GetForegroundWindow());

  /** Not shown at all, though Windows counts it as visible: on another virtual desktop, or a suspended app's. */
  const cloaked = (w: number) => {
    const value = [0];
    return DwmGetWindowAttribute(w, DWMWA_CLOAKED, value, 4) === 0 && value[0] !== 0;
  };
  const shown = (w: number) => !!IsWindow(w) && !IsIconic(w) && !!IsWindowVisible(w) && !cloaked(w);

  /** Whether any window above `hwnd` lies over `area`. This app's own click-through overlays do not count. */
  function covered(hwnd: number, area: Rect): boolean {
    let w = Number(GetWindow(hwnd, GW_HWNDPREV));
    for (let i = 0; w; i++, w = Number(GetWindow(w, GW_HWNDPREV))) {
      if (i >= MOST_ABOVE) return true;
      if (!shown(w)) continue;
      const r = { left: 0, top: 0, right: 0, bottom: 0 };
      if (!GetWindowRect(w, r)) return true;
      if (r.right <= area.left || r.left >= area.right || r.bottom <= area.top || r.top >= area.bottom) continue;
      const style = GetWindowLongW(w, GWL_EXSTYLE);
      if (style & WS_EX_LAYERED) {
        const key = [0], alpha = [255], flags = [0];
        // wholly see-through: nothing of it is in the picture
        if (GetLayeredWindowAttributes(w, key, alpha, flags) && flags[0] & LWA_ALPHA && alpha[0] === 0) continue;
      }
      const pid = [0];
      GetWindowThreadProcessId(w, pid);
      // ours, drawn over the game: they are in the picture while the game is in front as well
      if (pid[0] === process.pid && style & WS_EX_TRANSPARENT) continue;
      return true;
    }
    return false;
  }

  /** Whether `area` of the window may be copied now; `behind`: also while another window is in front. */
  function refused(hwnd: number, area: Rect, behind: boolean): 'away' | 'covered' | null {
    if (front() === hwnd) return null;
    if (!behind || !shown(hwnd)) return 'away';
    return covered(hwnd, area) ? 'covered' : null;
  }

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
    // the whole window only in front: the chat box is looked for in it, and nothing else of it is any business of ours
    if (all && front() !== hwnd) return 'away';
    if (front() !== hwnd && !shown(hwnd)) return 'away';
    const inside = size(hwnd), origin = { x: 0, y: 0 };
    if (!inside || !ClientToScreen(hwnd, origin)) return null;
    const width = all ? inside.width : cornerWidth(inside.width, inside.height), height = all ? inside.height : Math.min(CORNER.height, inside.height);
    if (width < 200 || height < 100) return null;
    const left = origin.x + inside.width - width;
    const area = { left, top: origin.y, right: left + width, bottom: origin.y + height };
    const before = refused(hwnd, area, !all);
    if (before) return before;
    const bits = copy(left, origin.y, width, height);
    // another window came over it meanwhile: its picture is thrown away
    const after = refused(hwnd, area, !all);
    if (after) return after;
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

  return { grab, whole, size, front, shown };
}
