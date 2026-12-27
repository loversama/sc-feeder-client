/**
 * Puts the one command into the game's chat: Enter, paste, Enter. Never letter by letter: with the chat window hidden,
 * letters would act as flight keys. It can send `/showlocation` and nothing else; no argument reaches it. Ordinary key
 * presses with fixed pauses. No Electron or native import: the keys and the clipboard come in as functions.
 */
export const COMMAND = '/showlocation';

export const SCAN = { escape: 0x01, enter: 0x1c, ctrl: 0x1d } as const;

/** Our own keys as Windows names them when held: not the player's while we hold them. */
const OWN = { enter: [0x0d], escape: [0x1b], paste: [0x11, 0xa2, 0x56] } as const;

export type Keys = {
  /** One key by its scan code. False when Windows refused it. */
  send(scan: number, up: boolean): boolean;
  /** The scan code of the V key on this keyboard layout. */
  pasteScan(): number | null;
  /** The game still has the keyboard. */
  gameInFront(): boolean;
  /** Any key or mouse button down right now, but for these. */
  anyHeld(except?: readonly number[]): boolean;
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

/** Time for the chat box to open: shorter, and a paste could reach the game as keys. */
export const OPEN_MS = 200;
/** Between the paste and the Enter that sends: too early only sends an empty line. */
export const PASTE_MS = 100;
export const KEY_MS = 30;
/** Keys, buttons, window and clipboard are looked at this often through every wait. */
export const WATCH_MS = 10;

/**
 * A key tapped while the box is open would land in it: everything is looked at all the way through, and once anything
 * is noticed nothing is pasted and the sending Enter is never pressed. After the first Enter such a way out shuts the box
 * with one key: Escape, which sends nothing, when the box is known to open here, a key may be in it or the command is;
 * else Enter (with Escape the game's menu could open).
 * First to last key: about 390 ms.
 */
export async function sendShowLocation(k: Keys, boxLikelyOpen: boolean, stopped?: (why: Disturbance) => void): Promise<Typed> {
  const v = k.pasteScan();
  if (!v) return 'layout';

  let ours: number | null = null;
  let why: Disturbance | null = null;
  const look = (own: readonly number[] = []) => {
    why ??= !k.gameInFront() ? 'window' : k.mouseHeld?.() ? 'mouse button' : k.anyHeld(own) ? 'key' : k.sticks?.() ? 'stick' : ours !== null && k.clipboardSeq() !== ours ? 'copy' : k.moved?.() ? 'steering' : null;
    return why;
  };
  const wait = async (ms: number, own: readonly number[] = []) => {
    const start = k.now?.();
    for (let t = 0; t < ms; ) {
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
  const giveUp = async (result: 'interrupted' | 'refused', pasted: boolean): Promise<Typed> => {
    if (why) stopped?.(why);
    if (!k.gameInFront()) return 'away';
    const escape = boxLikelyOpen || pasted || why === 'key';
    await tap(escape ? SCAN.escape : SCAN.enter, escape ? OWN.escape : OWN.enter);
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
  if (look()) return giveUp('interrupted', false);
  let pasted = false;
  try {
    pasted = k.send(SCAN.ctrl, false) && (await tap(v, OWN.paste));
  } finally {
    k.send(SCAN.ctrl, true);
  }
  if (!pasted) return giveUp('refused', false);
  await wait(PASTE_MS);
  if (look()) return giveUp('interrupted', true);
  return (await tap(SCAN.enter, OWN.enter)) ? 'typed' : giveUp('refused', true);
}
