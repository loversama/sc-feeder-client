/**
 * The player's clipboard around a try, and the program name of the window in front. No Electron or native import.
 */
import type { Saved } from './auto-ask';

/**
 * The formats a password manager adds to a copied password to keep it out of clipboard history, the cloud and
 * monitoring programs. Writing such a text back would lose the mark, so it is never read at all.
 */
export const PRIVATE_FORMATS = ['ExcludeClipboardContentFromMonitorProcessing', 'CanIncludeInClipboardHistory', 'CanUploadToCloudClipboard', 'Clipboard Viewer Ignore'] as const;

/** Only text is put back for certain. With anything else on the clipboard (a picture, files), nothing is typed. */
const RESTORABLE = new Set(['text/plain', 'text/html', 'text/rtf']);

export type Board = {
  availableFormats(): string[];
  readText(): string;
  readHTML(): string;
  readRTF(): string;
  write(data: { text?: string; html?: string; rtf?: string }): void;
  clear(): void;
};
export type Marks = { clipboardPrivate(): boolean; clipboardFormats(): number };

/** The clipboard's text; '' without reading it when it is marked private. */
export const readOpenText = (board: Pick<Board, 'readText'>, win: Pick<Marks, 'clipboardPrivate'> | null): string => (win?.clipboardPrivate() ? '' : board.readText());

/** What lies on the clipboard, to be given back; null when that could not be done safely. */
export function saveClipboard(board: Board, win: Marks): Saved | null {
  if (win.clipboardPrivate()) return null;
  const formats = board.availableFormats();
  if (formats.some((f) => !RESTORABLE.has(f)) || (!formats.length && win.clipboardFormats() > 0)) return null;
  // held in memory for this moment only
  const data: { text?: string; html?: string; rtf?: string } = {};
  if (formats.includes('text/plain')) data.text = board.readText();
  if (formats.includes('text/html')) data.html = board.readHTML();
  if (formats.includes('text/rtf')) data.rtf = board.readRTF();
  return { restore: () => (formats.length ? board.write(data) : board.clear()) };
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
