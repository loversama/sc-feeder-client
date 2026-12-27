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

export type Typed = 'typed' | 'interrupted' | 'refused' | 'layout';

/** Time for the chat box to open, and between presses. */
export const OPEN_MS = 200;
export const KEY_MS = 30;

/**
 * `boxLikelyOpen`: a try has worked in this game session, so Enter most likely did open the chat and Escape closes it.
 * Without that, Escape could open the game's menu instead: then nothing more is pressed.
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
  /** Every way out after the first Enter that did not send: close the box. Escape only while the game has the keyboard. */
  const giveUp = async (result: 'interrupted' | 'refused'): Promise<Typed> => {
    if (boxLikelyOpen && k.gameInFront()) await tap(SCAN.escape);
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
