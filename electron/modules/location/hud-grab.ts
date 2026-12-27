/**
 * One plain GDI copy of the top right corner of the game's window off the screen, through koffi. Windows only.
 * No capture session: nothing stays open, Windows draws no frame round the game, and nothing is kept in memory.
 * Only while the game is the window in front, so no other program's picture is looked at. No Electron import:
 * it runs on the reading thread (hud-worker.ts). The pixels stay in memory.
 */
import type { Picture } from '../../../shared/location/hud-read';

/** Enough for the game's block at the usual sizes of its text. */
export const CORNER = { width: 820, height: 520 };
const SRCCOPY = 0x00cc0020;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

export type Front = { exe: string; title: string };
/** The game's window: its program; only when Windows will not name it, the title. */
const isGame = (w: Front) => w.exe === 'starcitizen.exe' || (!w.exe && /^star citizen/i.test(w.title));

/**
 * `'away'`: the game is not in front. null: it is, and nothing could be copied.
 * `inFront`: the test's own window in its place (a build machine does not let a new window come to the front).
 */
export function loadGrab(koffi: any, wanted: (w: Front) => boolean = isGame, inFront?: () => number): () => Picture | 'away' | null {
  const user32 = koffi.load('user32.dll'), kernel32 = koffi.load('kernel32.dll'), gdi32 = koffi.load('gdi32.dll');
  koffi.struct('HUD_RECT', { left: 'int32_t', top: 'int32_t', right: 'int32_t', bottom: 'int32_t' });
  koffi.struct('HUD_POINT', { x: 'int32_t', y: 'int32_t' });
  koffi.struct('HUD_BITMAPINFOHEADER', {
    biSize: 'uint32_t', biWidth: 'int32_t', biHeight: 'int32_t', biPlanes: 'uint16_t', biBitCount: 'uint16_t', biCompression: 'uint32_t',
    biSizeImage: 'uint32_t', biXPelsPerMeter: 'int32_t', biYPelsPerMeter: 'int32_t', biClrUsed: 'uint32_t', biClrImportant: 'uint32_t',
  });

  const GetForegroundWindow = user32.func('uintptr_t __stdcall GetForegroundWindow()');
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hWnd, _Out_ uint32_t *pid)');
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(uintptr_t hWnd, _Out_ uint8_t *text, int max)');
  const OpenProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const QueryFullProcessImageNameW = kernel32.func('int __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint8_t *name, _Inout_ uint32_t *size)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(void *h)');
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

  function front(hwnd: number): Front {
    const text = Buffer.alloc(512);
    const n = GetWindowTextW(hwnd, text, 256);
    const pid = [0];
    GetWindowThreadProcessId(hwnd, pid);
    let exe = '';
    const h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0]);
    if (h) {
      const name = Buffer.alloc(2048), size = [1024];
      if (QueryFullProcessImageNameW(h, 0, name, size)) exe = name.toString('utf16le', 0, size[0] * 2).split('\\').pop()!.toLowerCase();
      CloseHandle(h);
    }
    return { exe, title: text.toString('utf16le', 0, Math.max(0, n) * 2) };
  }

  /** The screen's pixels in that rectangle, four bytes each, top row first. */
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

  return () => {
    const hwnd = inFront ? inFront() : GetForegroundWindow();
    if (!hwnd || !wanted(front(hwnd))) return 'away';
    const rect = { left: 0, top: 0, right: 0, bottom: 0 }, origin = { x: 0, y: 0 };
    if (!GetClientRect(hwnd, rect) || !ClientToScreen(hwnd, origin)) return null;
    const width = Math.min(CORNER.width, rect.right), height = Math.min(CORNER.height, rect.bottom);
    if (width < 200 || height < 100) return null;
    const bits = copy(origin.x + rect.right - width, origin.y, width, height);
    if (!bits) return null;
    // one byte a pixel, the smallest of the three colours
    const data = new Uint8Array(width * height);
    for (let i = 0, j = 0; i < data.length; i++, j += 4) data[i] = Math.min(bits[j], bits[j + 1], bits[j + 2]);
    return { width, height, data };
  };
}
