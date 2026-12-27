/**
 * Puts the one command into the game's chat: Enter, paste, Enter. Never letter by letter: with the chat window hidden,
 * letters would act as flight keys. It can send `/showlocation` and nothing else; no argument reaches it. Ordinary key
 * presses with fixed pauses. No Electron or native import: the keys and the clipboard come in as functions.
 */
export const COMMAND = '/showlocation';

export const SCAN = { escape: 0x01, enter: 0x1c, ctrl: 0x1d } as const;

export type Keys = {
  /** One key by its scan code. False when Windows refused it. */
  send(scan: number, up: boolean): boolean;
  /** The scan code of the V key on this keyboard layout. */
  pasteScan(): number | null;
  /** The game still has the keyboard. */
  gameInFront(): boolean;
  /** Any key or mouse button down right now. Asked only when everything sent here is up again. */
  anyHeld(): boolean;
  /** Goes up whenever anything is copied. */
  clipboardSeq(): number;
  writeClipboard(text: string): void;
  sleep(ms: number): Promise<void>;
};

/** 'away': another window came in front after the first Enter, so the chat box could not be shut. */
export type Typed = 'typed' | 'interrupted' | 'away' | 'refused' | 'layout';

/** Time for the chat box to open, and between presses. */
export const OPEN_MS = 200;
export const KEY_MS = 30;

/**
 * After the first Enter every way out that did not send shuts the chat box, so that flight keys don't end up in it:
 * Escape when a try has worked in this game session (Enter most likely did open the chat, and Escape sends nothing
 * typed into it), else one Enter (with Escape the game's menu could open). Nothing is ever pasted then.
 * First to last key: about 460 ms.
 */
export async function sendShowLocation(k: Keys, boxLikelyOpen: boolean): Promise<Typed> {
  const v = k.pasteScan();
  if (!v) return 'layout';

  const tap = async (scan: number): Promise<boolean> => {
    const down = k.send(scan, false);
    await k.sleep(KEY_MS);
    return k.send(scan, true) && down;
  };
  const disturbed = () => !k.gameInFront() || k.anyHeld();
  const giveUp = async (result: 'interrupted' | 'refused'): Promise<Typed> => {
    if (!k.gameInFront()) return 'away';
    await tap(boxLikelyOpen ? SCAN.escape : SCAN.enter);
    return result;
  };

  if (disturbed()) return 'interrupted';
  k.writeClipboard(COMMAND);
  const ours = k.clipboardSeq();
  if (!(await tap(SCAN.enter))) return 'refused';
  await k.sleep(OPEN_MS);
  // Something else copied meanwhile would be pasted into the chat: stop.
  if (disturbed() || k.clipboardSeq() !== ours) return giveUp('interrupted');
  let pasted = false;
  try {
    pasted = k.send(SCAN.ctrl, false) && (await tap(v));
  } finally {
    k.send(SCAN.ctrl, true);
  }
  if (!pasted) return giveUp('refused');
  await k.sleep(OPEN_MS);
  if (disturbed() || k.clipboardSeq() !== ours) return giveUp('interrupted');
  return (await tap(SCAN.enter)) ? 'typed' : giveUp('refused');
}
