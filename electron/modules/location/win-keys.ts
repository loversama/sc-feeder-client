/**
 * The few Windows calls behind the automatic /showlocation, through koffi (native, kept external). Windows only; null
 * when it cannot load, and then the rest of the app works as before. Ordinary window, clipboard and keyboard calls:
 * nothing is opened inside the game, no driver, no hooks.
 */
import { createRequire } from 'node:module';
import * as logger from '../logger';

export type WinKeys = {
  send(scan: number, up: boolean): boolean;
  pasteScan(): number | null;
  down(vk: number): boolean;
  anyHeld(): boolean;
  capsLock(): boolean;
  clipboardSeq(): number;
  clipboardFormats(): number;
  /** Program name (lower case) and title of the window in front. */
  foreground(): { exe: string; title: string };
};

const INPUT_KEYBOARD = 1;
const KEYEVENTF_KEYUP = 0x2;
const KEYEVENTF_SCANCODE = 0x8;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const VK_CAPITAL = 0x14;
/** Toggle locks and the input method's stand-in key are not presses somebody is making. */
const NOT_HELD = new Set([VK_CAPITAL, 0x90, 0x91, 0xe7, 0xff]);

let loaded: WinKeys | null | undefined;

export function winKeys(): WinKeys | null {
  if (loaded !== undefined) return loaded;
  loaded = null;
  if (process.platform !== 'win32') return loaded;
  try {
    loaded = load(createRequire(import.meta.url)('koffi'));
  } catch (e) {
    logger.warn('Location', `Automatic /showlocation is not available: ${(e as Error).message}`);
  }
  return loaded;
}

function load(koffi: any): WinKeys {
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  const KEYBDINPUT = koffi.struct({ wVk: 'uint16_t', wScan: 'uint16_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t' });
  // the biggest member gives the union its size
  const MOUSEINPUT = koffi.struct({ dx: 'int32_t', dy: 'int32_t', mouseData: 'uint32_t', dwFlags: 'uint32_t', time: 'uint32_t', dwExtraInfo: 'uintptr_t' });
  const INPUT = koffi.struct('VL_INPUT', { type: 'uint32_t', u: koffi.union({ mi: MOUSEINPUT, ki: KEYBDINPUT }) });

  const SendInput = user32.func('unsigned int __stdcall SendInput(unsigned int cInputs, VL_INPUT *pInputs, int cbSize)');
  const MapVirtualKeyW = user32.func('uint32_t __stdcall MapVirtualKeyW(uint32_t uCode, uint32_t uMapType)');
  const GetAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
  const GetKeyState = user32.func('short __stdcall GetKeyState(int vKey)');
  const GetClipboardSequenceNumber = user32.func('uint32_t __stdcall GetClipboardSequenceNumber()');
  const CountClipboardFormats = user32.func('int __stdcall CountClipboardFormats()');
  const GetForegroundWindow = user32.func('void * __stdcall GetForegroundWindow()');
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *pid)');
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(void *hWnd, _Out_ uint8_t *text, int max)');
  const OpenProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const QueryFullProcessImageNameW = kernel32.func('int __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint8_t *name, _Inout_ uint32_t *size)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(void *h)');

  const down = (vk: number) => (GetAsyncKeyState(vk) & 0x8000) !== 0;

  function exeOf(hwnd: unknown): string {
    const pid = [0];
    GetWindowThreadProcessId(hwnd, pid);
    // "query limited" gives the program's name and nothing else
    const h = pid[0] ? OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid[0]) : null;
    if (!h) return '';
    try {
      const name = Buffer.alloc(2048);
      const size = [1024];
      if (!QueryFullProcessImageNameW(h, 0, name, size)) return '';
      return name.toString('utf16le', 0, size[0] * 2).split('\\').pop()!.toLowerCase();
    } finally {
      CloseHandle(h);
    }
  }

  return {
    send(scan, up) {
      const ki = { wVk: 0, wScan: scan, dwFlags: KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0), time: 0, dwExtraInfo: 0 };
      return SendInput(1, [{ type: INPUT_KEYBOARD, u: { ki } }], koffi.sizeof(INPUT)) === 1;
    },
    pasteScan: () => MapVirtualKeyW('V'.charCodeAt(0), 0) || null,
    down,
    anyHeld() {
      for (let vk = 1; vk < 0xff; vk++) if (!NOT_HELD.has(vk) && down(vk)) return true;
      return false;
    },
    capsLock: () => (GetKeyState(VK_CAPITAL) & 1) !== 0,
    clipboardSeq: () => GetClipboardSequenceNumber(),
    clipboardFormats: () => CountClipboardFormats(),
    foreground() {
      const hwnd = GetForegroundWindow();
      if (!hwnd) return { exe: '', title: '' };
      const text = Buffer.alloc(512);
      const n = GetWindowTextW(hwnd, text, 256);
      return { exe: exeOf(hwnd), title: text.toString('utf16le', 0, Math.max(0, n) * 2) };
    },
  };
}

/** The game's window: its program; only when Windows will not name it, the title. */
export const isGameWindow = (w: { exe: string; title: string }) => w.exe === 'starcitizen.exe' || (!w.exe && /^star citizen/i.test(w.title));
