/**
 * The few Windows calls behind the automatic /showlocation, through koffi (native, kept external). Windows only; null
 * when it cannot load, and then the rest of the app works as before. Ordinary window, clipboard and keyboard calls:
 * nothing is opened inside the game, no driver, no hooks.
 */
import { createRequire } from 'node:module';
import * as logger from '../logger';
import { ASKING_FORMATS, namedOnce, noteAllows, PRIVATE_FORMATS } from './clipboard-guard';

export type WinKeys = {
  send(scan: number, up: boolean): boolean;
  pasteScan(): number | null;
  down(vk: number): boolean;
  anyHeld(): boolean;
  capsLock(): boolean;
  clipboardSeq(): number;
  clipboardFormats(): number;
  /** Every kind of content listed, '#n' for Windows' own numbers; null when the clipboard could not be opened. */
  clipboardFormatNames(): string[] | null;
  /** The copied content is marked as not to be kept, or its mark cannot be read right now. */
  clipboardPrivate(): boolean;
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
  const GetForegroundWindow = user32.func('uintptr_t __stdcall GetForegroundWindow()');
  const GetWindowThreadProcessId = user32.func('uint32_t __stdcall GetWindowThreadProcessId(uintptr_t hWnd, _Out_ uint32_t *pid)');
  const GetWindowTextW = user32.func('int __stdcall GetWindowTextW(uintptr_t hWnd, _Out_ uint8_t *text, int max)');
  const RegisterClipboardFormatW = user32.func('uint32_t __stdcall RegisterClipboardFormatW(const char16_t *name)');
  const OpenClipboard = user32.func('int __stdcall OpenClipboard(uintptr_t owner)');
  const CloseClipboard = user32.func('int __stdcall CloseClipboard()');
  const EnumClipboardFormats = user32.func('uint32_t __stdcall EnumClipboardFormats(uint32_t format)');
  const GetClipboardFormatNameW = user32.func('int __stdcall GetClipboardFormatNameW(uint32_t format, _Out_ uint8_t *name, int max)');
  const IsClipboardFormatAvailable = user32.func('int __stdcall IsClipboardFormatAvailable(uint32_t format)');
  const GetClipboardData = user32.func('void * __stdcall GetClipboardData(uint32_t format)');
  const GlobalSize = kernel32.func('size_t __stdcall GlobalSize(void *h)');
  const GlobalLock = kernel32.func('void * __stdcall GlobalLock(void *h)');
  const GlobalUnlock = kernel32.func('int __stdcall GlobalUnlock(void *h)');
  const OpenProcess = kernel32.func('void * __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)');
  const QueryFullProcessImageNameW = kernel32.func('int __stdcall QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint8_t *name, _Inout_ uint32_t *size)');
  const CloseHandle = kernel32.func('int __stdcall CloseHandle(void *h)');

  const down = (vk: number) => (GetAsyncKeyState(vk) & 0x8000) !== 0;

  const registered = (names: readonly string[]): number[] => names.map((name) => RegisterClipboardFormatW(name)).filter(Boolean);
  const privateFormats = registered(PRIVATE_FORMATS);
  const askingFormats = registered(ASKING_FORMATS);
  const there = (f: number) => IsClipboardFormatAvailable(f) !== 0;

  /** The first four bytes of one entry, the clipboard being open; null when they cannot be had. */
  function valueOf(format: number): Uint8Array | null {
    const h = GetClipboardData(format);
    const size = h ? Number(GlobalSize(h)) : 0;
    const p = size ? GlobalLock(h) : null;
    if (!p) return null;
    try {
      return Uint8Array.from(koffi.decode(p, koffi.array('uint8_t', Math.min(size, 4))));
    } finally {
      GlobalUnlock(h);
    }
  }
  /** The answer for one copy, so that the clipboard is opened once for it and not at every look. */
  let asked: { seq: number; kept: boolean } | null = null;

  /** One of the numbers says "keep out"; true as well when another program has the clipboard: ask again later. */
  function keptOut(): boolean {
    const marked = askingFormats.filter(there);
    if (!marked.length) return false;
    const seq: number = GetClipboardSequenceNumber();
    if (seq && asked && asked.seq === seq) return asked.kept;
    if (!OpenClipboard(0)) return true;
    try {
      const values = marked.map(valueOf);
      const kept = !values.every(noteAllows);
      if (values.every(Boolean)) asked = { seq, kept };
      return kept;
    } finally {
      CloseClipboard();
    }
  }

  function programOf(pid: number): string {
    // "query limited" gives the program's name and nothing else
    const h = pid ? OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid) : null;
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
  const exeOf = namedOnce(programOf);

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
    clipboardFormatNames() {
      if (!OpenClipboard(0)) return null;
      try {
        const names: string[] = [];
        const name = Buffer.alloc(512);
        for (let f = EnumClipboardFormats(0); f && names.length < 100; f = EnumClipboardFormats(f)) {
          // below 0xC000 are Windows' own numbers, above them names a program registered
          const n = f < 0xc000 ? 0 : GetClipboardFormatNameW(f, name, 256);
          names.push(n > 0 ? name.toString('utf16le', 0, n * 2) : `#${f}`);
        }
        return names;
      } finally {
        CloseClipboard();
      }
    },
    clipboardPrivate: () => privateFormats.some(there) || keptOut(),
    foreground() {
      const hwnd = GetForegroundWindow();
      if (!hwnd) return { exe: '', title: '' };
      const text = Buffer.alloc(512);
      const n = GetWindowTextW(hwnd, text, 256);
      const pid = [0];
      GetWindowThreadProcessId(hwnd, pid);
      return { exe: exeOf(hwnd, pid[0]), title: text.toString('utf16le', 0, Math.max(0, n) * 2) };
    },
  };
}

/** The game's window: its program; only when Windows will not name it, the title. */
export const isGameWindow = (w: { exe: string; title: string }) => w.exe === 'starcitizen.exe' || (!w.exe && /^star citizen/i.test(w.title));
