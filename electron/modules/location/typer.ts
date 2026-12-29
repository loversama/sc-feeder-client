/**
 * Puts the one command into the game's chat: Enter, paste, Enter. Never letter by letter. It can send `/showlocation` and
 * nothing else; no argument reaches it. The only keys ever pressed are Enter and Ctrl+V. Once the app has learned what the
 * open chat box looks like, after the first Enter no key at all until that box has been SEEN on the screen: with no box,
 * Ctrl and V are flight keys and a second Enter could confirm whatever is open. Before it has learned that, the caller
 * only tries while the player stands still or is on foot. A screen that can't be read: no key at all.
 * No Electron or native import: the keys, the clipboard and the look at the screen come in as functions.
 */
export const COMMAND = '/showlocation';

export const SCAN = { enter: 0x1c, ctrl: 0x1d } as const;

/** Our own key as Windows names it when held: not the player's while we hold it. */
const OWN_ENTER = [0x0d] as const;
/** The player's own keys that leave the chat box by themselves. */
const LEAVES = [0x0d, 0x1b] as const;

export type Keys = {
  /** One key by its scan code. False when Windows refused it. */
  send(scan: number, up: boolean): boolean;
  /**
   * Ctrl+V, both keys down and up again in ONE call to Windows: nothing (a crash, a kill, a stall) can come between
   * and leave Ctrl down. False when Windows did not take all of it.
   */
  paste(scan: number): boolean;
  /** The scan code that types V in the layout of the window in front; null when it has none. */
  pasteScan(): number | null;
  /** A picture of the screen before our Enter, to see the chat box by. */
  chat(): Promise<ChatEye | 'unreadable'>;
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
/** 'unseen': our Enter brought no chat box to be seen. 'unreadable': it could not be looked for. */
export type Typed = 'typed' | 'interrupted' | 'away' | 'refused' | 'layout' | 'unseen' | 'unreadable';
export type ChatEye = {
  /** False: the app does not know the box yet; `seen` then only keeps the picture and says yes. */
  learned: boolean;
  /** Is the box there now? */
  seen(): Promise<boolean>;
  /** It never showed. */
  missed(): void;
};
/** What got in the way, for the log. */
export type Disturbance = 'key' | 'mouse button' | 'stick' | 'window' | 'copy' | 'steering';

/** Nothing is pasted sooner than this after Enter, seen or not: the box takes its text a little after it shows. */
export const OPEN_MS = 200;
/** A box not seen by now is not pasted into. */
export const SEEN_MS = 1500;
/** One that shows up this late is still shut again. */
export const LATE_MS = 3000;
/** Between the paste and the Enter that sends: too early only sends an empty line. */
export const PASTE_MS = 100;
export const KEY_MS = 30;
/** Keys, buttons, window and clipboard are looked at this often through every wait. */
export const WATCH_MS = 10;

/**
 * Everything is looked at all the way through. Broken off before the paste, nothing is pasted, and one Enter shuts the
 * empty box only if the box is seen (not merely assumed). Broken off after it, the command is complete and goes out ('typed'), at once when a
 * key could still add to it. A player's key while the box is open may have left a character in it, which that Enter then
 * posts. The player's own Enter or Escape has left the box: nothing more is pressed. With another window in front nothing
 * is pressed either. A box that is not seen is left alone: should it be there after all, the player shuts it.
 */
export async function sendShowLocation(k: Keys, stopped?: (why: Disturbance) => void): Promise<Typed> {
  if (!k.pasteScan()) return 'layout';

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

  if (look()) {
    stopped?.(why!);
    return 'interrupted';
  }
  const eye = await k.chat();
  if (typeof eye === 'string') return eye;
  // the look took a moment: everything is asked once more before the first key
  if (look()) {
    stopped?.(why!);
    return 'interrupted';
  }
  /** Shuts the box, which has just been seen: only with the game in front and not already left by the player. */
  const shut = async (result: 'interrupted' | 'refused' | 'unseen'): Promise<Typed> => {
    if (why) stopped?.(why);
    if (!k.gameInFront()) return 'away';
    if (!left && eye.learned) await tap(SCAN.enter, OWN_ENTER);
    return result;
  };

  k.writeClipboard(COMMAND);
  ours = k.clipboardSeq();
  if (!(await tap(SCAN.enter, OWN_ENTER))) return 'refused';
  const began = k.now?.();
  let waited = 0;
  const since = () => (began === undefined ? waited : k.now!() - began);
  const pause = async (ms: number) => {
    await wait(ms);
    waited += ms;
  };
  await pause(OPEN_MS);
  let seen = false;
  // the player's own Enter or Escape, or another window: there is nothing left to look for
  while (!(seen = await eye.seen()) && !left && why !== 'window' && since() < (why ? LATE_MS : SEEN_MS)) await pause(WATCH_MS * 5);
  look();
  if (seen && !why) {
    const v = k.pasteScan();
    if (!v) return shut('refused');
    if (!k.paste(v)) return shut('refused');
    // copied meanwhile: what is in the box may be theirs, so nothing sends it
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
    return (await tap(SCAN.enter, OWN_ENTER)) ? 'typed' : shut('refused');
  }
  if (seen) return shut('interrupted');
  if (why) {
    stopped?.(why);
    return k.gameInFront() ? 'interrupted' : 'away';
  }
  // not seen in time: nothing is pasted. A box that shows up late is shut, anything else is left alone.
  while (!left && !why && since() < LATE_MS) {
    await pause(WATCH_MS * 10);
    if (await eye.seen()) {
      look();
      if (!why) return shut('unseen');
    }
  }
  if (why) stopped?.(why);
  else eye.missed();
  return 'unseen';
}
