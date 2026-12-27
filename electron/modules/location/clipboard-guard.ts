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

/** Text and solid pictures are put back for certain. With anything else (files, see-through pictures), nothing is typed. */
const RESTORABLE = new Set(['text/plain', 'text/html', 'text/rtf', 'image/png']);

/**
 * With a picture, every kind Windows lists must be one of these: a picture or text, or the bookkeeping of the program
 * that copied it. Anything else (files, a spreadsheet's own cells) would be lost, so nothing is typed then.
 * '#n' is one of Windows' own numbers: 1, 7 and 13 text, 16 its language, 2, 8 and 17 a bitmap.
 */
export const PICTURE_KINDS = new Set([
  '#1', '#2', '#7', '#8', '#13', '#16', '#17', 'PNG', 'image/png', 'HTML Format', 'Rich Text Format', 'DataObject', 'Ole Private Data',
  ...ASKING_FORMATS, 'Bitmap', 'System.Drawing.Bitmap', 'System.Windows.Media.Imaging.BitmapSource', 'Chromium internal source URL', 'Chromium internal source RFH token',
]);
/** Three 4K screens side by side are 25 million; beyond this a picture is left alone. */
export const MAX_PICTURE_PIXELS = 40_000_000;

export type Picture = { getSize(): { width: number; height: number }; toBitmap(): Buffer };
export type Board<P extends Picture = Picture> = {
  availableFormats(): string[];
  readText(): string;
  readHTML(): string;
  readRTF(): string;
  readImage(): P;
  write(data: { text?: string; html?: string; rtf?: string; image?: P }): void;
  clear(): void;
};
export type Marks = {
  clipboardPrivate(): boolean;
  clipboardFormats(): number;
  /** Every kind of content Windows lists; null when it could not be asked. */
  clipboardFormatNames(): string[] | null;
  clipboardSeq?(): number;
};

/** The clipboard's text; '' without reading it when it is marked private. */
export const readOpenText = (board: Pick<Board, 'readText'>, win: Pick<Marks, 'clipboardPrivate'> | null): string => (win?.clipboardPrivate() ? '' : board.readText());

export const clipboardEmpty = (board: Pick<Board, 'availableFormats'>, win: Pick<Marks, 'clipboardPrivate' | 'clipboardFormats'>): boolean =>
  !win.clipboardPrivate() && !board.availableFormats().length && win.clipboardFormats() === 0;

/** The copy whose picture was refused, so that it is not read again at every look. */
let refused: number | undefined;

/**
 * A see-through pixel. Writing a picture back changes what other programs see behind it, so such a picture is left
 * alone. (Print Screen and the usual screenshot tools make solid ones.)
 */
function seeThrough(p: Picture): boolean {
  const pixels = p.toBitmap();
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return true;
  return false;
}

const samePicture = (a: Picture, b: Picture) => {
  const x = a.getSize(), y = b.getSize();
  return x.width === y.width && x.height === y.height && a.toBitmap().equals(b.toBitmap());
};

/** What lies on the clipboard, to be given back; null when that could not be done safely. */
export function saveClipboard<P extends Picture>(board: Board<P>, win: Marks): Saved | null {
  if (win.clipboardPrivate()) return null;
  const formats = board.availableFormats();
  if (formats.some((f) => !RESTORABLE.has(f)) || (!formats.length && win.clipboardFormats() > 0)) return null;
  // held in memory for this moment only
  const data: { text?: string; html?: string; rtf?: string; image?: P } = {};
  if (formats.includes('image/png')) {
    const seq = win.clipboardSeq?.();
    if (seq !== undefined && seq === refused) return null;
    if (!win.clipboardFormatNames()?.every((k) => PICTURE_KINDS.has(k))) return null;
    const image = board.readImage();
    const { width, height } = image.getSize();
    if (!width || !height || width * height > MAX_PICTURE_PIXELS || seeThrough(image)) {
      refused = seq;
      return null;
    }
    data.image = image;
  }
  if (formats.includes('text/plain')) data.text = board.readText();
  if (formats.includes('text/html')) data.html = board.readHTML();
  if (formats.includes('text/rtf')) data.rtf = board.readRTF();
  return {
    restore() {
      if (!formats.length) return void board.clear();
      board.write(data);
      return !data.image || samePicture(data.image, board.readImage());
    },
  };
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
