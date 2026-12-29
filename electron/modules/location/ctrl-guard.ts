/**
 * Ctrl must never stay down for the player because of us: a note is kept while we hold it, and a later start that finds
 * the note and the key still down lets it go. No Electron or native import.
 */
import { SCAN } from './typer';

const VK_CONTROL = 0x11;

export type Note = { there(): boolean; set(down: boolean): void };

export function ctrlGuard(send: (scan: number, up: boolean) => boolean, down: (vk: number) => boolean, note: Note) {
  const mark = (held: boolean) => {
    try {
      note.set(held);
    } catch {
      // no note: the release in `finally` and at exit are still there
    }
  };
  if (note.there()) {
    if (down(VK_CONTROL)) send(SCAN.ctrl, true);
    mark(false);
  }
  return (scan: number, up: boolean): boolean => {
    if (scan === SCAN.ctrl && !up) mark(true);
    const taken = send(scan, up);
    if (scan === SCAN.ctrl && up && taken) mark(false);
    return taken;
  };
}
