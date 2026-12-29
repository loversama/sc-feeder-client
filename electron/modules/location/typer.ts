/**
 * Puts the one command into the game's chat: Enter, paste, Enter. Never letter by letter: with the chat window hidden,
 * letters would act as flight keys. It can send `/showlocation` and nothing else; no argument reaches it. The only keys
 * ever pressed are Enter and Ctrl+V: a key that leaves a chat box opens the game's menu when no box is open. Ordinary
 * key presses with fixed pauses. No Electron or native import: the keys and the clipboard come in as functions.
 */
export const COMMAND = '/showlocation';

export const SCAN = { enter: 0x1c, ctrl: 0x1d } as const;

/** Our own keys as Windows names them when held: not the player's while we hold them. */
const OWN = { enter: [0x0d], paste: [0x11, 0xa2, 0x56] } as const;
/** The player's own keys that leave the chat box by themselves. */
const LEAVES = [0x0d, 0x1b] as const;

export type Keys = {
  /** One key by its scan code. False when Windows refused it. */
  send(scan: number, up: boolean): boolean;
  /** The scan code of the V key on this keyboard layout. */
  pasteScan(): number | null;
  /** The game still has the keyboard. */
  gameInFront(): boolean;
  /** Any key or mouse button down right now, but for these. */
  anyHeld(except?: readonly number[]): boolean;
  /** This key is down, by Windows' name for it. */
  down?(vk: number): boolean;
  /** A mouse button is down; only said to the log. */
  mouseHeld?(): boolean;
  /** Goes up whenever anything is copied. */
  clipboardSeq(): number;
  writeClipboard(text: string): void;
  sleep(ms: number): Promise<void>;
  /** A millisecond clock, for waits looked at in small steps; counted by the steps when not there. */
  now?(): number;
  /** The ship no longer does what it did when the try began. */
  moved?(): boolean;
  /** A stick or pad was used since the last look. */
  sticks?(): boolean;
};

/** 'away': another window came in front after the first Enter, so the chat box could not be shut. */
export type Typed = 'typed' | 'interrupted' | 'away' | 'refused' | 'layout';
/** What got in the way, for the log. */
export type Disturbance = 'key' | 'mouse button' | 'stick' | 'window' | 'copy' | 'steering';

/**
 * Time for the chat box to open: shorter, and a paste could reach the game as movement keys. The game reads the key with
 * one frame, draws the box with a later one and takes text with the next. In play 200 ms was answered 4 times
 * of 8 and 600 ms 5 times of 6; but in a replayed flight the player's own keys broke off nearly every try of 600 ms,
 * and no more at 400 ms than at 250.
 */
export const OPEN_MS = 400;
/** Between the paste and the Enter that sends: too early only sends an empty line. */
export const PASTE_MS = 100;
export const KEY_MS = 30;
/** Keys, buttons, window and clipboard are looked at this often through every wait. */
export const WATCH_MS = 10;

/**
 * Everything is looked at all the way through. Broken off before the paste, nothing is pasted and one Enter shuts the
 * empty box. Broken off after it, the command is complete and goes out ('typed'), at once when a key could still add to
 * it. A player's key while the box is open may have left a character in it, which that Enter then posts: nothing else
 * that could take it out is safe with the box shut. The player's own Enter or Escape has left the box: nothing more is
 * pressed. With another window in front nothing is pressed either.
 * First to last key: about 590 ms.
 */
export async function sendShowLocation(k: Keys, stopped?: (why: Disturbance) => void): Promise<Typed> {
  const v = k.pasteScan();
  if (!v) return 'layout';

  let ours: number | null = null;
  let why: Disturbance | null = null;
  let keyed = false;
  let left = false;
  const look = (own: readonly number[] = []) => {
    const mouse = !!k.mouseHeld?.();
    const held = k.anyHeld(own);
    const key = held && !mouse;
    keyed ||= key;
    left ||= LEAVES.some((vk) => !(own as readonly number[]).includes(vk) && k.down?.(vk));
    why ??= !k.gameInFront() ? 'window' : mouse ? 'mouse button' : key ? 'key' : k.sticks?.() ? 'stick' : ours !== null && k.clipboardSeq() !== ours ? 'copy' : k.moved?.() ? 'steering' : null;
    return why;
  };
  const wait = async (ms: number, own: readonly number[] = [], cut?: () => boolean) => {
    const start = k.now?.();
    for (let t = 0; t < ms && !cut?.(); ) {
      const step = Math.min(WATCH_MS, ms - t);
      await k.sleep(step);
      t = start === undefined ? t + step : k.now!() - start;
      look(own);
    }
  };
  const tap = async (scan: number, own: readonly number[]): Promise<boolean> => {
    const down = k.send(scan, false);
    await wait(KEY_MS, own);
    return k.send(scan, true) && down;
  };
  const giveUp = async (result: 'interrupted' | 'refused'): Promise<Typed> => {
    if (why) stopped?.(why);
    if (!k.gameInFront()) return 'away';
    if (!left) await tap(SCAN.enter, OWN.enter);
    return result;
  };

  if (look()) {
    stopped?.(why!);
    return 'interrupted';
  }
  k.writeClipboard(COMMAND);
  ours = k.clipboardSeq();
  if (!(await tap(SCAN.enter, OWN.enter))) return 'refused';
  await wait(OPEN_MS);
  if (look()) return giveUp('interrupted');
  let pasted = false;
  try {
    pasted = k.send(SCAN.ctrl, false) && (await tap(v, OWN.paste));
  } finally {
    k.send(SCAN.ctrl, true);
  }
  if (!pasted) return giveUp('refused');
  // copied while the paste key was down: what is in the box may be theirs, so nothing sends it
  if (k.clipboardSeq() !== ours) {
    stopped?.('copy');
    return k.gameInFront() ? 'interrupted' : 'away';
  }
  await wait(PASTE_MS, [], () => keyed || why === 'window');
  look();
  if (why) stopped?.(why);
  if (!k.gameInFront()) return 'away';
  // their own Enter has sent it, or their Escape has dropped it
  if (left) return 'typed';
  return (await tap(SCAN.enter, OWN.enter)) ? 'typed' : giveUp('refused');
}
