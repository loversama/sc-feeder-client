/**
 * The automatic /showlocation: by need (shared/location/ask.ts), only in a good moment (shared/location/moment.ts),
 * sent by typer.ts, and the player's copied text given back. No Electron or native import.
 */
import { needAsk, urgentAsk, type AskInput, type AskReason, type Situation } from '../../../shared/location/ask';
import { ARRIVAL_QUIET_MS, badMoment, KeyWatch, SCREEN_WAIT_MS, VK, WATCHED_KEYS, type MomentInput } from '../../../shared/location/moment';
import { parseShowLocation, type Vec } from '../../../shared/location/geo';
import { sendShowLocation, type Keys } from './typer';

/** The game copies the line almost at once; this long without it and the try failed. */
export const ANSWER_MS = 3000;
const ANSWER_POLL_MS = 50;
const VK_ALT = 0x12;
/** The player's own key waits this long for a good moment, then it is forgotten: nothing is queued. */
export const ONCE_MS = 5000;
/** This long after a jump the position is urgent: shorter quiet, and a try that was not sent is made again. */
export const ARRIVAL_MS = 60_000;
/** Between two such tries, and how many of them: each may have opened the chat for a moment. */
export const RETRY_MS = 2000;
/** After a try that a key or a window broke off. */
const INTERRUPTED_MS = [2000, 4000, 8000];
/** Somebody waiting for a reading: this long without a key is enough, and this many tries a minute. */
export const URGENT_QUIET_MS = 250;
export const URGENT_PER_MIN = 3;
export const RETRIES = 3;
/** Something the player can change has been in the way this long: the settings say which. */
export const BLOCKED_SAY_MS = 20_000;

/** false: what was put back is not what was there. */
export type Saved = { restore(): boolean | void };

const CLIPBOARD_WAIT = 'the clipboard holds something that could not be put back';
const NOT_IN_FRONT = 'game not in front';
/** By the reason as logged. */
export const NO_FOLDER = 'Star Citizen folder not found';
export const BLOCKED_TEXT: Record<string, string> = {
  [NO_FOLDER]: 'Star Citizen folder not found: choose it under "Star Citizen folder".',
  'menu open': 'Waiting: a menu is open in the game.',
  'menu or map probably open': 'Waiting: a menu or map seems to be open in the game (Esc closes it).',
  'chat probably open': "Waiting: the game's chat seems to be open.",
  'chat hidden (F12)': "Waiting: the game's chat is hidden (F12).",
  'console probably open': "Waiting: the game's console seems to be open.",
  'camera mode': 'Waiting: the camera mode is on.',
  'caps lock': 'Waiting: Caps Lock is on.',
  [NOT_IN_FRONT]: 'Waiting: the game is not the window in front.',
  [CLIPBOARD_WAIT]: "Waiting: what is on your clipboard (files, a see-through picture, or something private) can't be given back. Copy some text.",
};

/** `badMoment`'s reasons in the log's words. The two about keys are one, so that flying does not fill the log. */
const WAITING: Record<string, string> = {
  'in a menu': 'menu open',
  chat: 'chat probably open',
  'hidden-chat': 'chat hidden (F12)',
  console: 'console probably open',
  screen: 'menu or map probably open',
  camera: 'camera mode',
  'key held': 'keys in use',
  'keys just used': 'keys in use',
};

export type AutoDeps = {
  keys: Keys & {
    down(vk: number): boolean;
    capsLock(): boolean;
  };
  now(): number;
  /** The switches are on. */
  on(): boolean;
  gameRunning(): boolean;
  /** What the need is worked out from; `lastAskAt` is filled in here. null = no live telemetry. */
  situation(now: number): Omit<AskInput, 'now' | 'lastAskAt'> | null;
  /** What telemetry says about the moment. */
  moment(now: number): Pick<MomentInput, 'menu' | 'down' | 'lastFightAt' | 'landing' | 'jumping'>;
  readClipboard(): string;
  /** null when the clipboard holds something that cannot be put back. */
  saveClipboard(): Saved | null;
  /** What is on it is marked private (and so reads as ''). */
  clipboardPrivate(): boolean;
  /** Nothing at all is on it. */
  clipboardEmpty(): boolean;
  /** Since when a route has been waiting for a reading; null = none is. */
  routeSince?(): number | null;
  /** The names of the kinds of content on it, for the log: never the content. */
  clipboardKinds?(): string;
  /** A better reason than "no live telemetry", when one is known. */
  noTelemetryWhy?(): string | null;
  /** A reading that came from a try. */
  take(p: Vec, at: number): void;
  /** What lies on the clipboard now is ours or old: it is not a new reading. */
  ignoreClipboard(): void;
  /** Words for the settings page; '' = all well. */
  status(text: string): void;
  /** One line for the app's log per try and per stop. Fixed words only: never coordinates, clipboard text or names. */
  log(line: string): void;
};

export const STOPPED_TEXT =
  'Stopped: twice no coordinates came back. Is the chat hidden (F12)? It tries again after your next landing or jump, or type /showlocation once.';
/** Before the one try in flight that nothing has proven yet. */
export const TAKE_OFF_QUIET_MS = 3000;

export class AutoAsk {
  #d: AutoDeps;
  #watch = new KeyWatch();
  #held = new Set<number>();
  /** The game was seen not to be the window in front. */
  #away = false;
  #lastKeyAt: number | null = null;
  #lastAskAt: number | null = null;
  /** The player's own key, until this time. */
  #onceUntil = 0;
  #busy = false;
  /** Set after two tries the game did not answer: no more on its own until a landing, an arrival or a new game. */
  #stopped = false;
  /** Tries without an answer in a row, not counting one a menu or map explains. */
  #failures = 0;
  #explained = false;
  /** Waiting for the menu or map to shut, at the latest until then. */
  #holdUntil = 0;
  /** When it stopped for want of an answer, and whether the ship has moved since. */
  #stoppedAt: number | null = null;
  #moved = false;
  #menu = false;
  /** A try has worked and nothing since could have hidden the chat: until then only tries while standing still. */
  #answered = false;
  /** Why it is waiting, as last written to the log. */
  #waiting = '';
  /** Since when the current reason has been in the way, and whether the settings say it. */
  #blocked: { why: string; since: number; said: boolean } | null = null;
  /** Not before this: a try that was not sent after a jump. */
  #retryAt = 0;
  #retries = 0;
  /** The arrival those tries belong to. */
  #retriesFor: number | null = null;
  /** When the tries of the last minute were: somebody waiting does not mean typing without end. */
  #tries: number[] = [];
  /** Tries in a row that a key or a window broke off. */
  #broken = 0;
  /** The one try in flight before the game has answered (a quick take-off). */
  #triedFlying = false;
  /** And the arrival whose one try in flight has been used. */
  #triedArrival: number | null = null;

  constructor(deps: AutoDeps) {
    this.#d = deps;
  }

  get stopped(): boolean {
    return this.#stopped;
  }

  /** What is in the way right now, in the log's words; '' = nothing. */
  get waitingFor(): string {
    return this.#blocked?.why ?? '';
  }

  /** A try is under way. */
  get asking(): boolean {
    return this.#busy;
  }

  /** What has been in the way long enough to be named, in a few words; '' = nothing. */
  get inTheWay(): string {
    const b = this.#blocked;
    return b?.said ? BLOCKED_TEXT[b.why].replace(/^Waiting: /, '').replace(/ \(.*$|, or something.*$|\.$/g, '') : '';
  }

  /** Would it ask on its own, for somebody doing this? */
  willAsk(situation: Situation, fixAt: number | null, arrivedAt: number | null = null): boolean {
    return this.#d.on() && !this.#stopped && this.#allowed(situation, fixAt, arrivedAt);
  }

  /**
   * Until the game has answered once: standing or on foot, and in open flight one try while there is no position yet,
   * and one after each quantum jump (a ship that drifts there may not stand again for a long time).
   */
  #allowed(situation: Situation, fixAt: number | null, arrivedAt: number | null): boolean {
    if (this.#answered || situation === 'standing' || situation === 'foot') return true;
    if (situation !== 'flying' && situation !== 'space') return false;
    if (arrivedAt !== null && arrivedAt !== this.#triedArrival && (fixAt === null || fixAt < arrivedAt)) return true;
    return fixAt === null && !this.#triedFlying;
  }

  /** The player's own key: once, as soon as the moment is good. */
  askOnce(): void {
    this.#onceUntil = this.#d.now() + ONCE_MS;
  }

  /** Coordinates arrived by the player's own doing: the chat works. */
  playerRead(): void {
    if (!this.#busy) this.#d.log('coordinates read, not from a try');
    this.#answered = true;
    if (this.#stopped) this.#d.status('');
    this.#clearFailures();
  }

  #clearFailures(): void {
    this.#stopped = false;
    this.#stoppedAt = null;
    this.#failures = 0;
    this.#explained = false;
    this.#holdUntil = 0;
  }

  /** Call often (every 50 ms or so) while the game runs: it follows the keys. */
  async tick(): Promise<void> {
    if (this.#busy) return;
    const d = this.#d;
    if (!d.gameRunning()) {
      this.#watch.reset();
      this.#lastAskAt = null;
      this.#onceUntil = 0;
      this.#waiting = '';
      this.#blocked = null;
      this.#retryAt = 0;
      this.#retriesFor = null;
      this.#triedFlying = false;
      this.#triedArrival = null;
      this.#answered = false;
      this.#tries = [];
      this.#broken = 0;
      if (this.#stopped) d.status('');
      this.#clearFailures();
      return;
    }
    const now = d.now();
    // Switched off and the own key not pressed: no key is read and no window looked at. What the chat does meanwhile
    // is unknown, so afterwards it is as before the first answer.
    if (now >= this.#onceUntil && !d.on()) {
      this.#watch.reset();
      this.#held.clear();
      this.#lastKeyAt = null;
      this.#answered = false;
      this.#unblock();
      return this.#wait('switched off');
    }
    const inFront = d.keys.gameInFront();
    for (const vk of WATCHED_KEYS) {
      const down = d.keys.down(vk);
      // only presses the game saw change its chat and screens
      // Tab with Alt is the player leaving for another window, not a map
      if (down && !this.#held.has(vk) && inFront && !(vk === VK.tab && d.keys.down(VK_ALT)) && this.#watch.press(vk, now)) this.#answered = false;
      if (down) this.#held.add(vk);
      else this.#held.delete(vk);
    }
    const keyHeld = d.keys.anyHeld();
    // keys used elsewhere don't count; back in the game, the quiet starts from there
    if (inFront && (keyHeld || this.#away)) this.#lastKeyAt = now;
    this.#away = !inFront;

    const once = now < this.#onceUntil;
    const menu = d.moment(now).menu;
    if (this.#menu && !menu) this.#watch.screenShut();
    this.#menu = menu;
    const situation = d.situation(now);
    if (this.#stopped && situation) this.#startAgain(situation);
    if (!once && this.#stopped) return; // said when it stopped
    if (!situation) return this.#wait(d.noTelemetryWhy?.() ?? 'no live telemetry');
    if (!once && now < this.#holdUntil && this.#watch.screenMaybeOpen) return this.#wait(WAITING.screen);
    let reason: AskReason | null = null;
    const input = { ...situation, now, lastAskAt: this.#lastAskAt, routeSince: d.routeSince?.() ?? null };
    if (!once) {
      if (!this.#allowed(situation.situation, situation.fixAt, situation.arrivedAt)) return this.#wait('the first try needs standing still or on foot');
      this.#tries = this.#tries.filter((t) => now - t < 60_000);
      reason = needAsk({ ...input, hurry: this.#failures === 0 && this.#tries.length < URGENT_PER_MIN });
      if (!reason) return this.#unblock();
      if (now < this.#retryAt) return;
    }
    // somebody waiting for it (a route, a lost position), or just arrived: the first moment without a held key
    // one unanswered try keeps the short quiet (the next one is only further off): hands are rarely still for longer
    const waited = !!reason && this.#tries.length < URGENT_PER_MIN && !!urgentAsk(input);
    const arrived = (reason === 'arrived' || reason === 'lost') && situation.arrivedAt !== null && now - situation.arrivedAt < ARRIVAL_MS;
    const urgent = waited || arrived;

    const flying = situation.situation === 'flying' || situation.situation === 'space';
    const takeOff = !once && !this.#answered && flying;
    const facts = { now, gameInFront: inFront, keyHeld, lastKeyAt: this.#lastKeyAt, quietMs: takeOff ? TAKE_OFF_QUIET_MS : waited ? URGENT_QUIET_MS : urgent ? ARRIVAL_QUIET_MS : undefined, open: this.#watch.open(now), capsLock: d.keys.capsLock(), ...d.moment(now) };
    const bad = badMoment({ ...facts, clipboardSafe: true });
    if (bad) return this.#wait(WAITING[bad] ?? bad);
    // looked at last: reading the clipboard is only worth it when everything else is right
    const saved = d.saveClipboard();
    if (!saved) return this.#wait(CLIPBOARD_WAIT);

    this.#waiting = '';
    this.#unblock();
    d.log(`asked (${once ? 'own key, ' : ''}${situation.situation})`);
    this.#busy = true;
    this.#onceUntil = 0;
    const before = this.#lastAskAt;
    this.#lastAskAt = now;
    if (takeOff) {
      this.#triedFlying = true;
      this.#triedArrival = situation.arrivedAt;
    }
    this.#tries.push(now);
    try {
      // nothing reached the game: right after a jump such a try does not count against the gap, a few times
      if (this.#retriesFor !== situation.arrivedAt) {
        this.#retriesFor = situation.arrivedAt;
        this.#retries = 0;
      }
      const result = await this.#ask(saved);
      if (result === 'interrupted') {
        // nothing was sent: again at the next good moment for as long as it is wanted, further apart each time
        this.#lastAskAt = before;
        this.#retryAt = d.now() + INTERRUPTED_MS[Math.min(this.#broken++, INTERRUPTED_MS.length - 1)];
      } else if (result === 'away') {
        // the chat may be open: only a few more, and only right after an arrival
        if (urgent && this.#answered && this.#retries < RETRIES) {
          this.#retries++;
          this.#lastAskAt = before;
          this.#retryAt = d.now() + RETRY_MS;
        }
      } else this.#broken = 0;
    } finally {
      this.#busy = false;
    }
  }

  /** Stopped for want of an answer: the next landing or arrival is worth one more try. */
  #startAgain(s: { situation: Situation; standingSince: number | null; arrivedAt: number | null }): void {
    if (this.#stoppedAt === null) return;
    if (s.situation === 'flying' || s.situation === 'space' || s.situation === 'quantum') this.#moved = true;
    const landed = this.#moved && s.situation === 'standing';
    const arrived = s.arrivedAt !== null && s.arrivedAt > this.#stoppedAt;
    if (!landed && !arrived) return;
    this.#clearFailures();
    this.#failures = 1; // one try: without an answer it stops again
    this.#d.status('');
    this.#d.log(`${landed ? 'landed' : 'arrived'}: trying again`);
  }

  #wait(why: string): void {
    this.#block(why);
    if (why === this.#waiting) return;
    this.#waiting = why;
    const kinds = why === CLIPBOARD_WAIT ? this.#d.clipboardKinds?.() : '';
    this.#d.log(`waiting: ${why}${kinds ? ` (${kinds})` : ''}`);
  }

  #block(why: string): void {
    const b = this.#blocked;
    // looking at the settings takes the game from the front: what was said stays
    if (b?.said && why === NOT_IN_FRONT) return;
    const now = this.#d.now();
    if (b?.why !== why) {
      this.#unblock();
      this.#blocked = { why, since: now, said: false };
    } else if (!b.said && BLOCKED_TEXT[why] && now - b.since >= BLOCKED_SAY_MS) {
      b.said = true;
      this.#d.status(BLOCKED_TEXT[why]);
    }
  }

  #unblock(): void {
    if (this.#blocked?.said) this.#d.status('');
    this.#blocked = null;
  }

  async #ask(saved: Saved): Promise<'interrupted' | 'away' | void> {
    const d = this.#d;
    const restore = () => {
      if (saved.restore() === false) d.log('the clipboard did not come back as it was');
    };
    const result = await sendShowLocation(d.keys, this.#answered);
    // After our own write the clipboard holds the command: anything newer is the game's answer or the player's own.
    const giveBack = () => {
      const now = d.readClipboard();
      // empty: the game clears it before it writes, and then nothing of anybody's is there
      if (now === '/showlocation' || (now === '' && d.clipboardEmpty())) restore();
      d.ignoreClipboard();
    };
    if (result !== 'typed') {
      giveBack();
      if (result === 'interrupted' || result === 'away') {
        d.log(result === 'away' ? 'interrupted, the game is not in front: nothing more pressed, the chat may be open' : 'interrupted (a key, another window or a copy), not sent');
        return result;
      }
      this.#stopped = true;
      d.log(result === 'layout' ? 'stopped: no paste key on this keyboard layout' : 'stopped: the key presses were refused');
      d.status(result === 'layout' ? 'Stopped: the paste key was not found on this keyboard layout.' : 'Stopped: Windows or the game refused the key presses.');
      return;
    }
    for (let waited = 0; waited <= ANSWER_MS; waited += ANSWER_POLL_MS) {
      await d.keys.sleep(ANSWER_POLL_MS);
      const text = d.readClipboard();
      // empty or not readable just now: the game empties the clipboard before it writes
      if (text === '/showlocation' || (text === '' && !d.clipboardPrivate())) continue;
      const p = parseShowLocation(text);
      if (!p) {
        d.ignoreClipboard(); // the player copied something themselves: theirs stays
        d.log('try dropped: something else was copied');
        return;
      }
      d.take(p, d.now() - ANSWER_POLL_MS / 2);
      restore();
      d.ignoreClipboard();
      this.#answered = true;
      this.#clearFailures();
      d.status('');
      d.log(`answered after ${waited + ANSWER_POLL_MS} ms`);
      return;
    }
    giveBack();
    // a map or menu that may be open swallows the keys: that is no reason to stop, once
    if (this.#watch.screenMaybeOpen && !this.#explained) {
      this.#explained = true;
      this.#holdUntil = d.now() + SCREEN_WAIT_MS;
      return d.log('no answer, a menu or map may be open: once more when it is shut');
    }
    if (++this.#failures < 2) return d.log('no answer');
    this.#stopped = true;
    this.#stoppedAt = d.now();
    this.#moved = false;
    d.log('no answer twice, stopped');
    d.status(STOPPED_TEXT);
  }
}
