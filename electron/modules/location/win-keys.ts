/**
 * The few Windows calls behind the automatic /showlocation, through koffi (native, kept external). Windows only; null
 * when it cannot load, and then the rest of the app works as before. Ordinary window, clipboard and keyboard calls:
 * nothing is opened inside the game, no driver, no hooks.
 */
import { createRequire } from 'node:module';
import * as logger from '../logger';
import { SCAN } from './typer';
import { StickWatch } from '../../../shared/location/sticks';
import { loadSticks } from './win-sticks';
import { ASKING_FORMATS, clipboardPart, MAX_CLIPBOARD_BYTES, namedOnce, noteAllows, PRIVATE_FORMATS, type ClipEntry, type Refusal } from './clipboard-guard';

export type WinKeys = {
  send(scan: number, up: boolean): boolean;
  /** Ctrl+V as one call: all four key changes or, should Windows take only some, both keys up again. */
  paste(scan: number): boolean;
  /** By the layout of the window in front, the one that will read the key. */
  pasteScan(): number | null;
  /** The window in front. */
  frontWindow(): number;
  /** The key left of 1, which opens the game's console: its code on the layout of the window in front. */
  consoleVk(): number;
  down(vk: number): boolean;
  anyHeld(except?: readonly number[]): boolean;
  mouseHeld(): boolean;
  /** The codes of the keys and buttons down now, without the ones `anyHeld` never counts. */
  heldKeys(): number[];
  now(): number;
  /** Since Windows last saw a key, a button or the mouse move. */
  inputIdleMs(): number;
  /** A stick or pad was used since the last look; null when Windows' joystick reading cannot be had. */
  sticks: (() => boolean) | null;
  capsLock(): boolean;
  clipboardSeq(): number;
  clipboardFormats(): number;
  /** Every kind of content listed, '#n' for Windows' own numbers; null when the clipboard could not be opened. */
  clipboardFormatNames(): string[] | null;
  /** Every kind of content with its bytes; why not when one cannot be copied, null when it could not be opened. */
  clipboardTake(): ClipEntry[] | Refusal | null;
  clipboardPut(entries: ClipEntry[]): boolean;
  /** The copied content is marked as not to be kept, or its mark cannot be read right now. */
  clipboardPrivate(): boolean;
  /** Program name (lower case) and title of the window in front. */
  foreground(): { exe: string; title: string };
};

const INPUT_KEYBOARD = 1;
const VK_V = 0x56;
const KEYEVENTF_KEYUP = 0x2;
const KEYEVENTF_SCANCODE = 0x8;
const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const VK_CAPITAL = 0x14;
/** Toggle locks and the input method's stand-in key are not presses somebody is making. */
const NOT_HELD = new Set([VK_CAPITAL, 0x90, 0x91, 0xe7, 0xff]);

let loaded: WinKeys | null | undefined;

/** On its own: without it the typing still works and the ship's movement stays the sign. */
function sticksUsed(koffi: any): (() => boolean) | null {
  try {
    const read = loadSticks(koffi);
    const watch = new StickWatch();
    let told = false;
    return () => {
      const used = watch.look(read(), performance.now());
      if (watch.ignored && !told) {
        told = true;
        logger.info('ShowLocation', 'a noisy stick axis or switch is left out');
      }
      return used;
    };
  } catch (e) {
    logger.warn('Location', `Sticks can't be read: ${(e as Error).message}`);
    return null;
  }
}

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
  const GetAsyncKeyState = user32.func('short __stdcall GetAsyncKeyState(int vKey)');
  const GetKeyState = user32.func('short __stdcall GetKeyState(int vKey)');
  const LASTINPUTINFO = koffi.struct('VL_LASTINPUT', { cbSize: 'uint32_t', dwTime: 'uint32_t' });
  const GetLastInputInfo = user32.func('int __stdcall GetLastInputInfo(_Inout_ VL_LASTINPUT *info)');
  const GetTickCount = kernel32.func('uint32_t __stdcall GetTickCount()');
  const GetClipboardSequenceNumber = user32.func('uint32_t __stdcall GetClipboardSequenceNumber()');
  const CountClipboardFormats = user32.func('int __stdcall CountClipboardFormats()');
  const MapVirtualKeyExW = user32.func('uint32_t __stdcall MapVirtualKeyExW(uint32_t uCode, uint32_t uMapType, uintptr_t layout)');
  const GetKeyboardLayout = user32.func('uintptr_t __stdcall GetKeyboardLayout(uint32_t thread)');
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
  const EmptyClipboard = user32.func('int __stdcall EmptyClipboard()');
  const SetClipboardData = user32.func('void * __stdcall SetClipboardData(uint32_t format, void *h)');
  const CreateWindowExW = user32.func('uintptr_t __stdcall CreateWindowExW(uint32_t ex, const char16_t *cls, const char16_t *name, uint32_t style, int x, int y, int w, int h, intptr_t parent, uintptr_t menu, uintptr_t instance, void *param)');
  const GlobalAlloc = kernel32.func('void * __stdcall GlobalAlloc(uint32_t flags, size_t bytes)');
  const GlobalFree = kernel32.func('void * __stdcall GlobalFree(void *h)');
  const copyOut = kernel32.func('void __stdcall RtlMoveMemory(_Out_ uint8_t *to, void *from, size_t bytes)');
  const copyIn = kernel32.func('void __stdcall RtlMoveMemory(void *to, const uint8_t *from, size_t bytes)');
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

  /**
   * Windows lets nothing be put on a clipboard that was opened without a window: a message-only one of our own (parent
   * -3), answered by the main process's message loop.
   */
  let owner = 0;
  const ownWindow = () => (owner ||= CreateWindowExW(0, 'STATIC', '', 0, 0, 0, 0, 0, -3, 0, 0, null));

  const nameBuffer = Buffer.alloc(512);
  /** '' for Windows' own numbers (below 0xC000), else the name a program registered. */
  const nameOf = (f: number) => (f < 0xc000 ? '' : nameBuffer.toString('utf16le', 0, GetClipboardFormatNameW(f, nameBuffer, 256) * 2));
  function listed(): number[] {
    const all: number[] = [];
    for (let f = EnumClipboardFormats(0); f && all.length < 100; f = EnumClipboardFormats(f)) all.push(f);
    return all;
  }

  function take(): ClipEntry[] | Refusal {
    const all = listed();
    if (all.length >= 100) return { why: 'too many kinds (100)', read: true };
    const kind = (f: number) => nameOf(f) || `#${f}`;
    const mb = (bytes: number) => `${Math.ceil(bytes / 1024 / 1024)} MB`;
    const entries: ClipEntry[] = [];
    let total = 0;
    for (const format of all) {
      const part = clipboardPart(format, nameOf(format));
      // of CF_DIB and CF_DIBV5 the one listed later is what Windows made of the first: put back as content of its own it
      // comes out shifted, so it is left to Windows again
      const dib = format === 8 || format === 17;
      if (part === 'skip' || (dib && entries.some((e) => e.format === 8 || e.format === 17))) continue;
      if (part === 'refuse') return { why: `kind not known (${kind(format)})`, read: true };
      const h = GetClipboardData(format);
      const size = h ? Number(GlobalSize(h)) : 0;
      const failed = () => ({ why: `empty read (${kind(format)}, of ${all.map(kind).join(', ')})`, read: false });
      if (!size) return failed();
      if (total + size > MAX_CLIPBOARD_BYTES) return { why: `too large (${kind(format)}, ${mb(total + size)})`, read: true };
      const p = GlobalLock(h);
      if (!p) return failed();
      try {
        const data = Buffer.allocUnsafe(size);
        copyOut(data, p, size);
        entries.push({ format, data });
      } finally {
        GlobalUnlock(h);
      }
      total += size;
    }
    return entries;
  }

  function put(entries: ClipEntry[]): boolean {
    // the memory first: nothing is emptied unless all of it can be put back
    const blocks: Array<{ format: number; h: unknown }> = [];
    for (const { format, data } of entries) {
      const h = GlobalAlloc(2 /* GMEM_MOVEABLE */, data.length);
      const p = h ? GlobalLock(h) : null;
      if (!p) {
        for (const b of blocks) GlobalFree(b.h);
        if (h) GlobalFree(h);
        return false;
      }
      copyIn(p, data, data.length);
      GlobalUnlock(h);
      blocks.push({ format, h });
    }
    // another program (clipboard history) may be reading what was just written
    let open = OpenClipboard(ownWindow());
    for (let i = 0; !open && i < 20; i++) {
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
      open = OpenClipboard(ownWindow());
    }
    let all = !!open && !!EmptyClipboard();
    for (const b of blocks) {
      // what Windows has taken is its own from then on
      if (!all || !SetClipboardData(b.format, b.h)) {
        GlobalFree(b.h);
        all = false;
      }
    }
    if (open) CloseClipboard();
    return all;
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
    paste(scan) {
      const key = (wScan: number, up: boolean) => ({ type: INPUT_KEYBOARD, u: { ki: { wVk: 0, wScan, dwFlags: KEYEVENTF_SCANCODE | (up ? KEYEVENTF_KEYUP : 0), time: 0, dwExtraInfo: 0 } } });
      const all = [key(SCAN.ctrl, false), key(scan, false), key(scan, true), key(SCAN.ctrl, true)];
      const taken = SendInput(all.length, all, koffi.sizeof(INPUT));
      if (taken === all.length) return true;
      if (taken > 0) SendInput(2, [key(scan, true), key(SCAN.ctrl, true)], koffi.sizeof(INPUT));
      return false;
    },
    // by the game's own layout: ours can put V somewhere else, and another key would then go out with Ctrl
    pasteScan() {
      const thread = GetWindowThreadProcessId(GetForegroundWindow(), [0]);
      return MapVirtualKeyExW(VK_V, 0 /* key to scan code */, GetKeyboardLayout(thread)) || null;
    },
    frontWindow: () => Number(GetForegroundWindow()),
    // by where the key is, not by its character: on a UK keyboard the code of US ` is the apostrophe
    consoleVk() {
      const thread = GetWindowThreadProcessId(GetForegroundWindow(), [0]);
      return MapVirtualKeyExW(0x29, 1 /* scan code to key */, GetKeyboardLayout(thread)) || 0xc0;
    },
    down,
    mouseHeld: () => [1, 2, 4, 5, 6].some(down),
    now: () => performance.now(),
    sticks: sticksUsed(koffi),
    inputIdleMs: () => {
      const info = { cbSize: koffi.sizeof(LASTINPUTINFO), dwTime: 0 };
      // both count milliseconds since Windows started, and wrap together
      return GetLastInputInfo(info) ? (GetTickCount() - info.dwTime) >>> 0 : 0;
    },
    heldKeys() {
      const held: number[] = [];
      for (let vk = 1; vk < 0xff; vk++) if (!NOT_HELD.has(vk) && down(vk)) held.push(vk);
      return held;
    },
    anyHeld(except?: readonly number[]) {
      for (let vk = 1; vk < 0xff; vk++) if (!NOT_HELD.has(vk) && !except?.includes(vk) && down(vk)) return true;
      return false;
    },
    capsLock: () => (GetKeyState(VK_CAPITAL) & 1) !== 0,
    clipboardSeq: () => GetClipboardSequenceNumber(),
    clipboardFormats: () => CountClipboardFormats(),
    clipboardFormatNames() {
      if (!OpenClipboard(0)) return null;
      try {
        return listed().map((f) => nameOf(f) || `#${f}`);
      } finally {
        CloseClipboard();
      }
    },
    clipboardTake() {
      if (!OpenClipboard(ownWindow())) return null;
      try {
        return take();
      } finally {
        CloseClipboard();
      }
    },
    clipboardPut: put,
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
