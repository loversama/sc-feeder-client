/**
 * The automatic /showlocation: by need (shared/location/ask.ts), only in a good moment (shared/location/moment.ts),
 * sent by typer.ts, and the player's copied text given back. No Electron or native import.
 */
import { needAsk, type AskInput } from '../../../shared/location/ask';
import { badMoment, KeyWatch, WATCHED_KEYS, type MomentInput } from '../../../shared/location/moment';
import { parseShowLocation, type Vec } from '../../../shared/location/geo';
import { sendShowLocation, type Keys } from './typer';

/** The game copies the line almost at once; this long without it and the try failed. */
export const ANSWER_MS = 3000;
const ANSWER_POLL_MS = 50;
/** The player's own key waits this long for a good moment, then it is forgotten: nothing is queued. */
export const ONCE_MS = 5000;

export type Saved = { restore(): void };

export type AutoDeps = {
  keys: Keys & {
    down(vk: number): boolean;
    capsLock(): boolean;
  };
  now(): number;
  /** The switches are on. */
  on(): boolean;
  /** The line with "Turn off" has really been on this player's screen. */
  noticeShown(): boolean;
  gameRunning(): boolean;
  /** What the need is worked out from; `lastAskAt` is filled in here. null = no live telemetry. */
  situation(now: number): Omit<AskInput, 'now' | 'lastAskAt'> | null;
  /** What telemetry says about the moment. */
  moment(now: number): Pick<MomentInput, 'menu' | 'down' | 'lastFightAt' | 'landing' | 'jumping'>;
  readClipboard(): string;
  /** null when the clipboard holds something that cannot be put back. */
  saveClipboard(): Saved | null;
  /** A reading that came from a try. */
  take(p: Vec, at: number): void;
  /** What lies on the clipboard now is ours or old: it is not a new reading. */
  ignoreClipboard(): void;
  /** Words for the settings page; '' = all well. */
  status(text: string): void;
};

export const STOPPED_TEXT =
  'Stopped: no coordinates came back. Is the chat hidden (F12)? Press your /showlocation key, or type /showlocation once, to start again.';

export class AutoAsk {
  #d: AutoDeps;
  #watch = new KeyWatch();
  #held = new Set<number>();
  #lastKeyAt: number | null = null;
  #lastAskAt: number | null = null;
  /** The player's own key, until this time. */
  #onceUntil = 0;
  #busy = false;
  /** Set after a try the game did not answer: no more on its own. */
  #stopped = false;
  /** A try has worked and nothing since could have hidden the chat: until then only tries while standing still. */
  #answered = false;

  constructor(deps: AutoDeps) {
    this.#d = deps;
  }

  get stopped(): boolean {
    return this.#stopped;
  }

  /** The player's own key: once, as soon as the moment is good. */
  askOnce(): void {
    this.#onceUntil = this.#d.now() + ONCE_MS;
  }

  /** Coordinates arrived by the player's own doing: the chat works. */
  playerRead(): void {
    this.#answered = true;
    if (this.#stopped) this.#d.status('');
    this.#stopped = false;
  }

  /** Call often (every 50 ms or so) while the game runs: it follows the keys. */
  async tick(): Promise<void> {
    if (this.#busy) return;
    const d = this.#d;
    if (!d.gameRunning()) {
      this.#watch.reset();
      this.#lastAskAt = null;
      this.#onceUntil = 0;
      this.#answered = false;
      if (this.#stopped) d.status('');
      this.#stopped = false;
      return;
    }
    const now = d.now();
    const inFront = d.keys.gameInFront();
    for (const vk of WATCHED_KEYS) {
      const down = d.keys.down(vk);
      // only presses the game saw change its chat and screens
      if (down && !this.#held.has(vk) && inFront && this.#watch.press(vk, now)) this.#answered = false;
      if (down) this.#held.add(vk);
      else this.#held.delete(vk);
    }
    const keyHeld = d.keys.anyHeld();
    if (keyHeld) this.#lastKeyAt = now;

    const once = now < this.#onceUntil;
    if (!once && (!d.on() || !d.noticeShown() || this.#stopped)) return;
    const situation = d.situation(now);
    if (!situation) return;
    if (!once) {
      if (!this.#answered && situation.situation !== 'standing' && situation.situation !== 'foot') return;
      if (!needAsk({ ...situation, now, lastAskAt: this.#lastAskAt })) return;
    }

    const facts = { now, gameInFront: inFront, keyHeld, lastKeyAt: this.#lastKeyAt, open: this.#watch.open(now), capsLock: d.keys.capsLock(), ...d.moment(now) };
    if (badMoment({ ...facts, clipboardSafe: true })) return;
    // looked at last: reading the clipboard is only worth it when everything else is right
    const saved = d.saveClipboard();
    if (!saved) return;

    this.#busy = true;
    this.#onceUntil = 0;
    this.#lastAskAt = now;
    try {
      await this.#ask(saved);
    } finally {
      this.#busy = false;
    }
  }

  async #ask(saved: Saved): Promise<void> {
    const d = this.#d;
    const result = await sendShowLocation(d.keys, this.#answered);
    // After our own write the clipboard holds the command: anything newer is the game's answer or the player's own.
    const giveBack = () => {
      if (d.readClipboard() === '/showlocation') saved.restore();
      d.ignoreClipboard();
    };
    if (result !== 'typed') {
      giveBack();
      if (result === 'interrupted') return;
      this.#stopped = true;
      d.status(result === 'layout' ? 'Stopped: the paste key was not found on this keyboard layout.' : 'Stopped: Windows or the game refused the key presses.');
      return;
    }
    for (let waited = 0; waited <= ANSWER_MS; waited += ANSWER_POLL_MS) {
      await d.keys.sleep(ANSWER_POLL_MS);
      const text = d.readClipboard();
      if (text === '/showlocation') continue;
      const p = parseShowLocation(text);
      if (!p) {
        d.ignoreClipboard(); // the player copied something themselves: theirs stays
        return;
      }
      d.take(p, d.now() - ANSWER_POLL_MS / 2);
      saved.restore();
      d.ignoreClipboard();
      this.#answered = true;
      this.#stopped = false;
      d.status('');
      return;
    }
    this.#stopped = true;
    giveBack();
    d.status(STOPPED_TEXT);
  }
}
