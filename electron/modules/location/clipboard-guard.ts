/**
 * The player's clipboard around a try, and the program name of the window in front. No Electron or native import.
 */
import type { Saved } from './auto-ask';

/**
 * The formats a password manager adds to a copied password to keep it out of clipboard history, the cloud and
 * monitoring programs. Writing such a copy back would lose the mark, so it is never read at all. These two say so by
 * being there.
 */
export const PRIVATE_FORMATS = ['ExcludeClipboardContentFromMonitorProcessing', 'Clipboard Viewer Ignore'] as const;
/**
 * These two carry a number: 0 = keep out, anything else = allowed (the Windows Snipping Tool sets 1 on every snip).
 * Giving an allowed copy back without them changes nothing.
 */
export const ASKING_FORMATS = ['CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard'] as const;

/** Whether the number of an `ASKING_FORMATS` entry allows it; null = it could not be read, which counts as no. */
export const noteAllows = (value: Uint8Array | null): boolean => !!value && value.length >= 4 && value.subarray(0, 4).some((b) => b !== 0);

/**
 * What the clipboard holds is given back as the bytes it was: every kind that is a block of memory, whatever is in it.
 * 160 MB in all is two 4K screenshots' worth and held for this moment only.
 */
export const MAX_CLIPBOARD_BYTES = 160 * 1024 * 1024;

/** One kind of content: Windows' number for it and its bytes. */
export type ClipEntry = { format: number; data: Uint8Array };

/** Kinds that stand for files or for an object another program holds: their bytes alone would not be the content. */
const NOT_BYTES = /^(FileDrop|FileNameW?|FileGroupDescriptorW?|FileContents|Shell IDList Array|Shell Object Offsets|Embed Source|Embedded Object|Link Source( Descriptor)?|Object Descriptor|Native|OwnerLink|ObjectLink)$/i;

/**
 * Of one kind on the clipboard (`name`: '' for Windows' own numbers): copy its bytes; skip it (Windows or the copying
 * program makes it again); or refuse, and then nothing is typed.
 */
export function clipboardPart(format: number, name: string): 'copy' | 'skip' | 'refuse' {
  // a bitmap handle and its palette are made by Windows from the DIB; OLE's own notes point at the program that copied
  if (format === 2 || format === 9 || name === 'DataObject' || name === 'Ole Private Data') return 'skip';
  // drawings as GDI objects, files (CF_HDROP), owner-drawn and private handles
  if (format === 3 || format === 14 || format === 15 || (format >= 0x80 && format <= 0x8e) || (format >= 0x200 && format <= 0x3ff)) return 'refuse';
  return NOT_BYTES.test(name) ? 'refuse' : 'copy';
}

/**
 * Why a copy was not taken, in kinds and sizes only. `read`: the clipboard answered, so asking again soon would say the
 * same; false = a kind came back empty or not at all, which the program that copied it may only have been busy over.
 */
export type Refusal = { why: string; read: boolean };

export type Board = { availableFormats(): string[]; readText(): string };
export type Marks = {
  clipboardPrivate(): boolean;
  clipboardFormats(): number;
  /** Everything on it (`clipboardPart`); a `Refusal` when it cannot all be copied, null when it could not be opened. */
  clipboardTake(): ClipEntry[] | Refusal | null;
  /** Empties it and puts these back; false when not all of it went. */
  clipboardPut(entries: ClipEntry[]): boolean;
  clipboardSeq?(): number;
};

/** The clipboard's text; '' without reading it when it is marked private. */
export const readOpenText = (board: Pick<Board, 'readText'>, win: Pick<Marks, 'clipboardPrivate'> | null): string => (win?.clipboardPrivate() ? '' : board.readText());

export const clipboardEmpty = (board: Pick<Board, 'availableFormats'>, win: Pick<Marks, 'clipboardPrivate' | 'clipboardFormats'>): boolean =>
  !win.clipboardPrivate() && !board.availableFormats().length && win.clipboardFormats() === 0;

/** A copy that was refused is looked through again only this much later; after an empty or failed read, sooner. */
export const LOOK_AGAIN_MS = 5000;
export const AFTER_FAILED_READ_MS = 1000;
const refused = new WeakMap<Marks, { seq: number | undefined; until: number; said: string }>();

/** What lies on the clipboard, to be given back; null when that could not be done safely. */
export function saveClipboard(win: Marks, log: (line: string) => void = () => {}, now = Date.now()): Saved | null {
  const seq = win.clipboardSeq?.();
  const last = refused.get(win);
  const same = !!last && last.seq === seq;
  /** Said once for each copy and reason, however often it is looked at. */
  const refuse = (why: string, wait: number) => {
    if (!same || last!.said !== why) log(`clipboard not taken: ${why}`);
    refused.set(win, { seq, until: now + wait, said: why });
    return null;
  };
  // never read at all
  if (win.clipboardPrivate()) return refuse('marked private', 0);
  if (same && now < last!.until) return null;
  const entries = win.clipboardTake();
  if (!entries) return null;
  if (!Array.isArray(entries)) return refuse(entries.why, entries.read ? LOOK_AGAIN_MS : AFTER_FAILED_READ_MS);
  refused.delete(win);
  return { restore: () => win.clipboardPut(entries) };
}

/**
 * Asks `name` once for each window and process: a process is opened to learn its program's name, and the game is to
 * be opened as seldom as that allows, not every time somebody looks which window is in front.
 */
export function namedOnce(name: (pid: number) => string): (window: number, pid: number) => string {
  const known = new Map<string, string>();
  return (window, pid) => {
    const key = `${window}:${pid}`;
    let exe = known.get(key);
    if (exe === undefined) {
      if (known.size >= 64) known.delete(known.keys().next().value as string);
      known.set(key, (exe = name(pid)));
    }
    return exe;
  };
}
