/**
 * The automatic /showlocation: by need (shared/location/ask.ts), only in a good moment (shared/location/moment.ts),
 * sent by typer.ts, and the player's copied text given back. No Electron or native import.
 */
import { KEYS_OVERDUE_MS } from '../../../shared/location/route-words';
import { OTHER_APP } from '../../../shared/location/other-app';
import { needAsk, urgentAsk, type AskInput, type AskReason, type Situation } from '../../../shared/location/ask';
import { badMoment, KeyWatch, MENU_KEYS, MENU_WAIT_MS, QUIET_MS, VK, WATCHED_KEYS, type MomentInput } from '../../../shared/location/moment';
import { BROKEN_AGAIN_MS, BROKEN_IN_A_ROW, BROKEN_REST_MS, busyWith, alwaysCounts, DUE_QUIET_MS, DUE_STEADY_MS, isDue, keyKind, overLimit, STUCK_MS, FLYING_EVERY_MS, FOOT_AT_MOST_MS, FOOT_STILL_MS, GOOD_M, GOOD_OF_HEIGHT, SPACE_STEADY_MS, Steady, STEADY_MS, stillEven, unchanged, type ShipSample } from '../../../shared/location/good-moment';
import { parseShowLocation, type Vec } from '../../../shared/location/geo';
import { sendShowLocation, type Keys } from './typer';

/** The game copies the line almost at once; this long without it and the try failed. */
export const ANSWER_MS = 3000;
const ANSWER_POLL_MS = 50;
const VK_ALT = 0x12;
/** The player's own key waits this long for a good moment, then it is forgotten: nothing is queued. */
export const ONCE_MS = 5000;
/** Keys still held this long after the player's own key: the order is dropped and they're told. */
export const ORDER_KEYS_MS = 1500;
export const LET_GO = 'Let go of the keys for a moment';
/** How long that stays up. */
const LET_GO_MS = 3000;
/** This long after a jump the position is urgent: shorter quiet, and a try that was not sent is made again. */
export const ARRIVAL_MS = 60_000;
/** The game named the place from before the jump: again after this. */
export const RETRY_MS = 2000;
/** Somebody waiting for a reading: this many tries a minute. */
export const URGENT_PER_MIN = 3;
/** Something the player can change has been in the way this long: the settings say which. */
export const BLOCKED_SAY_MS = 20_000;

/** A key or mouse button down this long is said: a stuck key, or a program that holds one. */
export const HELD_SAY_MS = 20_000;
export const HELD_TEXT = 'Waiting: a key or mouse button has been held for a while. A stuck key, push-to-talk or a controller tool can do that.';
/** How many lines "Copy what happened" keeps. */
export const HISTORY = 60;

/** While something is tried or waited for, one line about it this often. */
export const SUMMARY_MS = 60_000;

/** A reading still wanted after a try broke off is asked for again after this. */
export const UNSURE_MS = 10_000;
/** Just out of a jump: a try the ship itself broke off is made again after 3 s of calm flight, this often per arrival. */
export const SWAYED_AGAIN = 2;
/** One broken-off try in this long is all the short pause may cost: after one, the usual pause until it is over. */
export const BROKEN_WINDOW_MS = 600_000;
/** A line the player began (Enter, then letters) is theirs this long after the last letter. */
export const TYPING_MS = 10_000;
const TYPING_KEYS = [0x20, ...Array.from({ length: 43 }, (_, n) => 0x30 + n)];
/** A reading due this long: the route box says why it waits. */
export const OVERDUE_MS = 60_000;
/** The key-free gaps counted each minute. */
export const GAPS_MS = [250, 400, 600, 1500];

export type LastTry = { at: number; result: 'answered' | 'no answer' | 'not sent' };
/** For the settings: why nothing is happening, in plain words, and how the last automatic try went. */
export type AutoView = {
  reason: string;
  last: LastTry | null;
  /** Since when this has been the reason. */
  since: number | null;
  /** When the last reading came. */
  fixAt: number | null;
};

/** false: what was put back is not what was there. */
export type Saved = { restore(): boolean | void };

const CLIPBOARD_WAIT = 'the clipboard holds something that could not be put back';
const NOT_IN_FRONT = 'game not in front';
const NOTHING = 'nothing to ask';
const NOT_LEARNED = 'chat box not learned';
/** The chat box is known, so a try can't stray: after no answer it is made again after this, once per occasion. */
export const AGAIN_AFTER_MS = 180_000;
export const AGAIN_TEXT = 'No coordinates came back. It tries again in a few minutes. If the chat box is open, close it.';
/** After one try without an answer. */
export const ONCE_MORE_TEXT = 'No coordinates came back. It tries again after your next landing or jump, or when you sit down. If the chat box is open, close it.';
const VK_LBUTTON = 0x01;
/** A reason we only guess from keys is said as a guess. Never an order to press something for one. */
export const SEEMS: Record<string, string> = {
  'menu or map probably open': 'a menu or map is open',
  'chat probably open': 'the chat is open',
  'chat hidden (F12)': 'the chat is hidden',
  'console probably open': 'the console is open',
  'camera mode': 'you are in camera mode',
};
/** The reason in a few calm words, for the route box. */
const CALM: Record<string, string> = {
  ...Object.fromEntries(Object.entries(SEEMS).map(([why, what]) => [why, `Waiting: looks like ${what}`])),
  'keys in use': 'Waiting: keys in use',
  'menu open': 'Waiting: a menu is open',
  steering: 'Waiting: the ship is turning',
  'in a fight': 'Waiting: a fight',
  low: 'Waiting: flying low',
  turret: 'Waiting: at a turret',
  'gun in hand': 'Waiting: weapon in hand',
  jump: 'Waiting: quantum jump',
  landing: 'Waiting: landing gear down',
  downed: 'Waiting: you are down',
  'caps lock': 'Waiting: Caps Lock is on',
  'resting after a broken try': 'Waiting: resting after your input',
  'asked a short while ago': 'Waiting: asked a short while ago',
};
/** By the reason as logged. */
export const NO_FOLDER = 'Star Citizen folder not found';
export const BLOCKED_TEXT: Record<string, string> = {
  [NO_FOLDER]: 'Star Citizen folder not found: choose it under "Star Citizen folder".',
  [OTHER_APP]: 'Off: your other VOIDLOG is running. Quit it (its icon by the clock) and this test app types.',
  'menu open': 'Waiting: a menu is open in the game.',
  'menu or map probably open': `Waiting: it looks like ${SEEMS['menu or map probably open']}.`,
  'chat probably open': `Waiting: it looks like ${SEEMS['chat probably open']}.`,
  'chat hidden (F12)': `Waiting: it looks like ${SEEMS['chat hidden (F12)']}.`,
  'console probably open': `Waiting: it looks like ${SEEMS['console probably open']}.`,
  'camera mode': `Waiting: it looks like ${SEEMS['camera mode']}.`,
  'caps lock': 'Waiting: Caps Lock is on.',
  [NOT_IN_FRONT]: 'Waiting: the game is not the window in front.',
  [CLIPBOARD_WAIT]: "Waiting: what is on your clipboard (files, a see-through picture, or something private) can't be given back. Copy some text.",
};

/** Reasons that pass by themselves: shown when the settings are open, never announced. */
const PASSING: Record<string, string> = {
  'keys in use': 'Waiting: keys or a mouse button are in use.',
  [NOT_LEARNED]: 'Waiting: until it knows your chat box it only asks in a seat that is landed or standing still, or on foot once the chat has answered.',
  downed: 'Waiting: you are down.',
  fight: 'Waiting: a fight has just been going on.',
  'in a fight': 'Waiting: a fight has just been going on.',
  steering: 'Waiting: it asks when the ship holds its course or stands.',
  low: 'Waiting: flying close to the ground.',
  turret: 'Waiting: you are at a turret or a station.',
  'gun in hand': 'Waiting: you have a weapon in your hand.',
  'resting after a broken try': 'Waiting: your input broke off the last try, so it leaves you alone for a while.',
  'asked a short while ago': 'Ready: it asked a short while ago.',
  'nothing to ask': 'Ready: it asks when the position is needed.',
  landing: 'Waiting: the landing gear is down.',
  jump: 'Waiting: a quantum jump is under way.',
  'switched off': 'Switched off.',
  'no live telemetry': 'Waiting: no live telemetry from the game.',
  'the first try needs standing still or on foot': 'Waiting: the first time it asks only when you stand still or are on foot.',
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
  fight: 'in a fight',
};

export type AutoDeps = {
  keys: Keys & {
    down(vk: number): boolean;
    capsLock(): boolean;
    /** The console key's code on this layout; `VK.grave` when not said. */
    consoleVk?(): number;
    /** The codes of the keys and buttons down now. */
    heldKeys?(): number[];
    /** How long ago Windows last saw a key, a button or the mouse move. */
    inputIdleMs?(): number;
  };
  now(): number;
  /** The position comes another way just now (read off the screen). */
  elsewhere?(): boolean;
  /** The switches are on. */
  on(): boolean;
  gameRunning(): boolean;
  /** What the need is worked out from; `lastAskAt` is filled in here. null = no live telemetry. */
  situation(now: number): Omit<AskInput, 'now' | 'lastAskAt'> | null;
  /** What telemetry says about the moment. */
  moment(now: number): Pick<MomentInput, 'menu' | 'down' | 'lastFightAt' | 'landing' | 'jumping'> & { seated?: boolean; ship?: ShipSample; gunInHand?: boolean; turret?: boolean };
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
  /** Why another program's typing rules ours out (the test build beside the installed app); null = nothing does. */
  otherApp?(): string | null;
  /** A better reason than "no live telemetry", when one is known. */
  noTelemetryWhy?(): string | null;
  /** The app knows what the open chat box looks like; until then it only tries while the player is not flying. */
  chatLearned(): boolean;
  /** The try was answered: a lesson in what the box looks like. */
  chatLesson(): void;
  /** A reading that came from a try. false: it is the place from before the last jump, asked too early. */
  take(p: Vec, at: number): boolean | void;
  /** What lies on the clipboard now is ours or old: it is not a new reading. */
  ignoreClipboard(): void;
  /** Words for the settings page; '' = all well. */
  status(text: string): void;
  /** One line for the app's log per try and per stop. Fixed words only: never coordinates, clipboard text or names. */
  log(line: string): void;
};

export const STOPPED_TEXT =
  'Still no coordinates. It tries again after your next landing or jump, or when you sit down; typing /showlocation yourself in the game chat does it at once. Is the chat hidden (F12)? If the game runs as administrator, VOIDLOG has to as well.';
/** Before the one try in flight that nothing has proven yet. */
export const TAKE_OFF_QUIET_MS = 3000;

const newCount = () => ({ tries: 0, answered: 0, notSent: 0, broken: 0, waited: new Map<string, number>(), dueMs: 0, pauses: 0, used: 0, passed: new Map<string, number>() });

export class AutoAsk {
  #d: AutoDeps;
  #watch = new KeyWatch();
  /** How the ship flew when last compared: a change shows somebody at the controls. */
  #course: ShipSample | null = null;
  #held = new Set<number>();
  /** Since when each key is down, and how the ship flew then. */
  #holds = new Map<number, { since: number; ship?: ShipSample; said?: boolean }>();
  /** Keys that are down but don't count. */
  #stuck: number[] = [];
  /** A line the player seems to be typing: Enter, then letters, not sent. */
  #ownLine: { at: number; typedAt: number | null } | null = null;
  /** The last key, button or stick; the mouse moving alone is not in it. */
  #lastPressAt: number | null = null;
  #steadyShort = new Steady(DUE_STEADY_MS);
  #isSteadyShort = false;
  /** Just out of a jump an even change of speed is calm too: for the first try, and after one the ship broke off. */
  #even = new Steady(DUE_STEADY_MS, true);
  #isEven = false;
  #settled = new Steady(STEADY_MS, true);
  #isSettled = false;
  #swayed: { arrival: number; times: number } | null = null;
  /** Since when a reading has been due; null = none is. */
  #dueSince: number | null = null;
  #dueTick = 0;
  /** A key-free pause while one is due, and the last reason not to use it. */
  #pause: { why: string } | null = null;
  /** The last try the player broke off: for BROKEN_WINDOW_MS after it the short pause is not used. */
  #lastBrokenAt: number | null = null;
  /** What was in the way last while the game was in front. */
  #inGame: { why: string; since: number } | null = null;
  #fixAt: number | null = null;
  /** The game was seen not to be the window in front. */
  #away = false;
  /** Whether keys have stood in the way of the reading now due, and whether that has lasted. */
  #keysBlocked = false;
  #keysOverdue = false;
  /** A letter long held when the game left the front: did it read up while the game was away? */
  #leftHolding: { keys: number[]; up: boolean } | null = null;
  /** The letters down at the last look with the game in front: by the first look elsewhere they may read up. */
  #lettersInGame: number[] = [];
  #lastKeyAt: number | null = null;
  #lastAskAt: number | null = null;
  /** The player's own key, until this time. */
  #onceUntil = 0;
  #orderedAt = 0;
  /** Until when the player is asked to let go of the keys; 0 = not. */
  #letGoUntil = 0;
  #busy = false;
  /** Set after a try the game did not answer: no more on its own until a landing, an arrival or sitting down. */
  #stopped = false;
  #menu = false;
  /** A try has worked and nothing since could have hidden the chat: until then only tries while standing still. */
  #answered = false;
  /** Why it is waiting, as last written to the log. */
  #waiting = '';
  /** Since when the current reason has been in the way, and whether the settings say it. */
  #blocked: { why: string; since: number; said: boolean; fault?: boolean } | null = null;
  /** Not before this: the answer from before the jump. */
  #retryAt = 0;
  /** After a try the player broke off: not before this. */
  #restUntil = 0;
  #lastFootAskAt: number | null = null;
  /** A try brought nothing: the reading stays wanted. */
  #owed = false;
  #steady = new Steady();
  #isSteady = false;
  #steadyLong = new Steady(SPACE_STEADY_MS);
  #isSteadyLong = false;
  #lastShotAt: number | null = null;
  /** Input up to here was our own typing. */
  #ownUntil = 0;
  #brokenAt: number | null = null;
  /** When the tries of the last minute were: somebody waiting does not mean typing without end. */
  #tries: number[] = [];
  /** Tries in a row that a key or a window broke off. */
  #broken = 0;
  /** The one try in flight before the game has answered (a quick take-off). */
  #triedFlying = false;
  /** And the arrival whose one try in flight has been used. */
  #triedArrival: number | null = null;
  /** A guess of a hidden chat or a console has run out: one try is allowed, also in flight. */
  #careful = false;
  #heldSince: number | null = null;
  #heldSaid = false;
  #last: LastTry | null = null;
  #history: string[] = [];
  /** A reading has come back this game session, from a try or typed by the player. */
  #everAnswered = false;
  /** What the last minute held, for one line. */
  #count = newCount();
  #countSince: number | null = null;
  #tickAt: number | null = null;
  #freeSince: number | null = null;
  #gaps = GAPS_MS.map(() => 0);
  /** What was waited for since the last arrival, for the log. */
  #arrival: { at: number; waited: Set<string>; told: boolean } | null = null;

  constructor(deps: AutoDeps) {
    this.#d = deps;
  }

  get view(): AutoView {
    const now = this.#blocked?.why ?? this.#waiting;
    // the settings are looked at outside the game: what was in the way inside it is what matters
    const before = now === NOT_IN_FRONT ? this.#inGame : null;
    const why = before?.why ?? now;
    const text = why ? (BLOCKED_TEXT[why] ?? PASSING[why] ?? `Waiting: ${why}.`) : 'Ready: it asks when the position is needed.';
    const reason = this.#busy
      ? 'Asking now.'
      : this.#heldSaid
        ? HELD_TEXT
        : this.#stopped
          ? this.#stoppedText
          : before ? `${text} (before you left the game)` : text;
    return { reason, last: this.#last, since: before?.since ?? this.#blocked?.since ?? null, fixAt: this.#fixAt };
  }

  /** Why a reading that has been due for long is still not asked for; '' = none is. */
  get overdue(): string {
    if (this.#dueSince === null || this.#d.now() - this.#dueSince <= OVERDUE_MS) return '';
    const now = this.#blocked?.why ?? this.#waiting;
    return CALM[now === NOT_IN_FRONT ? (this.#inGame?.why ?? '') : now] ?? '';
  }

  /** The last lines of what happened, oldest first: fixed words and times, nothing of where or who. */
  get history(): string[] {
    return [...this.#history];
  }

  /** A line for the log and for "Copy what happened". What kinds a clipboard holds stays out of the copy. */
  note(line: string): void {
    this.#d.log(line);
    const at = new Date(this.#d.now()).toTimeString().slice(0, 8);
    this.#history.push(`${at} ${line.includes('clipboard') ? line.replace(/ \(.*$/, '') : line}`);
    if (this.#history.length > HISTORY) this.#history.shift();
  }

  /** The last try brought nothing, and the reading it was for is still wanted. */
  get silent(): boolean {
    return this.#owed && this.#last?.result === 'no answer';
  }

  /** The last two tries brought nothing: the player is shown how to ask by hand, until something answers. */
  get unanswered(): boolean {
    return this.#stopped;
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
    return this.#d.on() && !this.#d.elsewhere?.() && !this.#stopped && this.#allowed(situation, fixAt, arrivedAt);
  }

  /**
   * Until the game has answered once: standing or on foot, and in open flight one try while there is no position yet,
   * and one after each quantum jump (a ship that drifts there may not stand again for a long time).
   */
  #allowed(situation: Situation, fixAt: number | null, arrivedAt: number | null): boolean {
    if (this.#answered || situation === 'standing' || situation === 'foot') return true;
    if (situation !== 'flying' && situation !== 'space') return false;
    if (this.#careful) return true;
    if (arrivedAt !== null && arrivedAt !== this.#triedArrival && (fixAt === null || fixAt < arrivedAt)) return true;
    return fixAt === null && !this.#triedFlying;
  }

  /**
   * A key the player pressed for a position (their own, or the route's) is their order: our guesses, waits and pauses
   * don't hold it back, only what is surely so.
   */
  askOnce(by: 'own key' | 'route key' = 'own key'): void {
    // a try under way already brings the answer
    if (this.#busy) return this.note(`${by} pressed: already asking`);
    this.note(`${by} pressed`);
    this.#orderedAt = this.#d.now();
    this.#onceUntil = this.#orderedAt + ONCE_MS;
    this.#letGoUntil = 0;
  }

  /** The player's own key was given up because keys stayed held. */
  /** A position has been due for a minute, and keys have stood in its way. */
  get keysOverdue(): boolean {
    return this.#keysOverdue;
  }

  /** For the log: the kind only, never which key. Says whether a key that looks held really stays down elsewhere. */
  #letterAway(inFront: boolean): void {
    const held = () => (this.#d.keys.heldKeys?.() ?? []).filter((vk) => keyKind(vk) === 'letter');
    if (!inFront) {
      if (!this.#away && this.#heldSaid && this.#lettersInGame.length) this.#leftHolding = { keys: this.#lettersInGame, up: false };
      const left = this.#leftHolding;
      if (left && !left.up) {
        const down = held();
        left.up = left.keys.some((vk) => !down.includes(vk));
      }
      return;
    }
    const down = held();
    this.#lettersInGame = down;
    const left = this.#leftHolding;
    if (!left) return;
    this.#leftHolding = null;
    this.note(`held letter: up while the game was away ${left.up ? 'yes' : 'no'}, down again on return ${left.keys.some((vk) => down.includes(vk)) ? 'yes' : 'no'}`);
  }

  get letGo(): boolean {
    return this.#d.now() < this.#letGoUntil;
  }

  /** Coordinates arrived by the player's own doing: the chat works. */
  playerRead(): void {
    if (!this.#busy) this.note('coordinates read, not from a try');
    this.#owed = false;
    this.#watch.proven();
    this.#everAnswered = true;
    this.#careful = false;
    this.#answered = true;
    if (this.#stopped) this.#d.status('');
    this.#clearFailures();
  }

  /** What the settings say while stopped. */
  #stoppedText = STOPPED_TEXT;
  /** Tries in a row the game did not answer: from the second the words say more. */
  #failures = 0;
  /** Since when it is stopped by that, and what the ship and player have done since. null: not that kind of stop. */
  #stoppedAt: number | null = null;
  #moved = false;
  #afoot = false;
  /** Unanswered tries since the last answer or occasion. */
  #inRow = 0;

  /** A try without an answer: no further one until the next occasion, and no more trust in the chat on foot. */
  #stop(why: string): void {
    this.#answered = false;
    if (this.#d.chatLearned() && ++this.#inRow < 2) {
      // nothing is pasted without the box being seen: the next try costs one Enter at the most
      this.#retryAt = this.#d.now() + AGAIN_AFTER_MS;
      this.#failures++;
      this.note(`${why}, again in ${AGAIN_AFTER_MS / 60_000} minutes`);
      this.#d.status(AGAIN_TEXT);
      return;
    }
    this.#stopped = true;
    this.#stoppedAt = this.#d.now();
    this.#moved = this.#afoot = false;
    this.#stoppedText = ++this.#failures === 1 ? ONCE_MORE_TEXT : STOPPED_TEXT;
    this.note(`${why}, no further try until the next landing, jump or sitting down`);
    this.#d.status(this.#stoppedText);
  }

  /** The next occasion: a landing, an arrival by quantum jump, or sitting down again. */
  #startAgain(s: { situation: Situation; arrivedAt: number | null }): void {
    if (this.#stoppedAt === null) return;
    if (s.situation === 'flying' || s.situation === 'space' || s.situation === 'quantum') this.#moved = true;
    const landed = this.#moved && s.situation === 'standing';
    const arrived = s.arrivedAt !== null && s.arrivedAt > this.#stoppedAt;
    if (s.situation === 'foot') this.#afoot = true;
    const sat = this.#afoot && s.situation !== 'foot' && s.situation !== 'quantum';
    if (!landed && !arrived && !sat) return;
    this.#stopped = false;
    this.#stoppedAt = null;
    this.#inRow = 0;
    this.#d.status('');
    this.note(`${landed ? 'landed' : arrived ? 'arrived' : 'sat down'}: trying again`);
  }

  #clearFailures(): void {
    this.#stopped = false;
    this.#failures = 0;
    this.#inRow = 0;
    this.#stoppedAt = null;
  }

  /** Call often (every 50 ms or so) while the game runs: it follows the keys. */
  async tick(): Promise<void> {
    if (this.#busy) return;
    const d = this.#d;
    if (!d.gameRunning()) {
      this.#ownLine = this.#pause = this.#inGame = this.#dueSince = null;
      this.#lastBrokenAt = null;
      this.#watch.reset();
      this.#lastAskAt = null;
      this.#onceUntil = 0;
      this.#waiting = '';
      this.#blocked = null;
      this.#retryAt = 0;
      this.#restUntil = 0;
      this.#lastFootAskAt = null;
      this.#owed = false;
      this.#steady.next(undefined, 0);
      this.#isSteady = false;
      this.#steadyLong.next(undefined, 0);
      this.#isSteadyLong = false;
      this.#lastShotAt = null;
      this.#brokenAt = null;
      this.#triedFlying = false;
      this.#triedArrival = null;
      this.#answered = false;
      this.#careful = false;
      this.#heldSince = null;
      this.#heldSaid = false;
      this.#arrival = null;
      this.#tries = [];
      this.#broken = 0;
      if (this.#stopped) d.status('');
      this.#clearFailures();
      this.#everAnswered = false;
      this.#countSince = this.#tickAt = null;
      this.#count = newCount();
      this.#freeSince = null;
      this.#gaps.fill(0);
      return;
    }
    this.#keysOverdue = false;
    const now = d.now();
    this.#summarise(now);
    if (this.#letGoUntil && now >= this.#letGoUntil) {
      this.#letGoUntil = 0;
      d.status(this.#stopped ? this.#stoppedText : '');
    }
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
    if (this.#watch.lapsed(now)) {
      this.#careful = true;
      this.note('hidden chat or console no longer assumed: one careful try');
    }
    const consoleVk = d.keys.consoleVk?.() ?? VK.grave;
    for (const vk of WATCHED_KEYS) {
      const down = d.keys.down(vk === VK.grave ? consoleVk : vk);
      // only presses the game saw change its chat and screens
      // Tab with Alt is the player leaving for another window, not a map
      // Tab in a ship's seat is the radar ping, not a map
      // aboard, Tab and I open neither
      if (down && !this.#held.has(vk) && inFront && !(vk === VK.tab && d.keys.down(VK_ALT)) && !((vk === VK.tab || vk === VK.i) && d.moment(now).seated)) {
        if (vk === VK.enter) this.#ownLine = this.#ownLine ? null : { at: now, typedAt: null };
        if (vk === VK.escape) this.#ownLine = null;
        if (this.#watch.press(vk, now)) this.#answered = false;
        if (MENU_KEYS.includes(vk)) this.#course = null;
      }
      if (down && inFront && vk === VK.f4) this.#watch.cameraHeld(now);
      if (down) this.#held.add(vk);
      else this.#held.delete(vk);
    }
    if (this.#ownLine) {
      if (inFront && TYPING_KEYS.some((vk) => d.keys.down(vk))) this.#ownLine.typedAt = now;
      else if (now - (this.#ownLine.typedAt ?? this.#ownLine.at) >= TYPING_MS) this.#ownLine = null;
    }
    this.#stuck = this.#stuckKeys(now);
    const keyHeld = d.keys.anyHeld(this.#stuck);
    this.#gap(inFront && !keyHeld ? now : null, now);
    // keys used elsewhere don't count; back in the game, the quiet starts from there
    if (inFront && (keyHeld || this.#away)) this.#lastKeyAt = this.#lastPressAt = now;
    this.#letterAway(inFront);
    this.#away = !inFront;
    // the mouse moving counts as much as a key: somebody is looking, aiming or steering
    const idle = d.keys.inputIdleMs?.();
    if (inFront && idle !== undefined && now - idle > this.#ownUntil) this.#lastKeyAt = Math.max(this.#lastKeyAt ?? 0, now - idle);
    // a stick or pad counts like a key; looked at only while the game is in front
    const stick = inFront && !!d.keys.sticks?.();
    if (stick) this.#lastKeyAt = this.#lastPressAt = now;
    const seen = d.moment(now);
    // any sign of flying or walking ends a guessed menu or map at once
    const turned = !!seen.seated && !!seen.ship && !!this.#course && !unchanged(this.#course, seen.ship);
    if (seen.ship && (turned || !this.#course)) this.#course = seen.ship;
    if (stick || turned || (inFront && !d.keys.mouseHeld?.() && d.keys.anyHeld([...MENU_KEYS, ...this.#stuck]))) this.#watch.flying();
    this.#isSteady = this.#steady.next(seen.ship, now);
    this.#isSteadyShort = this.#steadyShort.next(seen.ship, now);
    this.#isEven = this.#even.next(seen.ship, now);
    this.#isSettled = this.#settled.next(seen.ship, now);
    this.#isSteadyLong = this.#steadyLong.next(seen.ship, now);
    if (inFront && seen.ship && seen.ship.speed >= 1 && d.keys.down(VK_LBUTTON)) this.#lastShotAt = now;
    if (this.#brokenAt !== null && seen.menu) {
      if (now - this.#brokenAt < 1000) this.note('the menu showed right after a broken try');
      this.#brokenAt = null;
    }
    if (keyHeld && inFront) this.#heldSince ??= now;
    else if (!keyHeld) {
      this.#heldSince = null;
      if (this.#heldSaid) {
        this.#heldSaid = false;
        d.status(this.#stopped ? this.#stoppedText : '');
      }
    }
    if (this.#heldSince !== null && !this.#heldSaid && now - this.#heldSince >= HELD_SAY_MS) {
      this.#heldSaid = true;
      this.note(`${d.keys.mouseHeld?.() ? 'a mouse button' : 'a keyboard key'} has been held for over 20 s`);
      // the kind only, never which key: a stuck key or push-to-talk can be told from flying
      const down = d.keys.heldKeys?.();
      if (down?.length) this.note(`held: ${down.map(keyKind).join(', ')}`);
      d.status(HELD_TEXT);
    }

    const once = now < this.#onceUntil;
    if (once && keyHeld && inFront && now - this.#orderedAt >= ORDER_KEYS_MS) {
      this.#onceUntil = 0;
      this.#letGoUntil = now + LET_GO_MS;
      d.status(`${LET_GO}.`);
      return this.note('own order dropped: keys still held after 1.5 s');
    }
    const menu = d.moment(now).menu;
    if (this.#menu && !menu) this.#watch.screenShut();
    this.#menu = menu;
    const situation = d.situation(now);
    // another way reads the position: nothing is typed, the player's own key included
    if (d.elsewhere?.()) {
      this.#onceUntil = 0;
      this.#unblock();
      return this.#wait('read from the display');
    }
    if (this.#stopped && situation) this.#startAgain(situation);
    if (!once && this.#stopped) return; // said when it stopped
    if (!situation) return this.#wait(d.noTelemetryWhy?.() ?? 'no live telemetry');
    this.#fixAt = situation.fixAt;
    const due = isDue({ ...situation, now, routeSince: d.routeSince?.() ?? null });
    this.#account(due, inFront && !keyHeld, now);
    if (!due) this.#keysBlocked = false;
    else if (keyHeld && inFront) this.#keysBlocked = true;
    this.#keysOverdue = this.#dueSince !== null && this.#keysBlocked && now - this.#dueSince >= KEYS_OVERDUE_MS;
    let reason: AskReason | null = null;
    const landedAt = situation.arrivedAt;
    if (landedAt !== null && this.#arrival?.at !== landedAt) this.#arrival = { at: landedAt, waited: new Set(), told: false };
    this.#tries = this.#tries.filter((t) => now - t < 60_000);
    // a fresh arrival does not wait out the gap since the try before the jump
    const freshArrival = landedAt !== null && now - landedAt < ARRIVAL_MS && (situation.fixAt === null || situation.fixAt < landedAt) && this.#tries.length < URGENT_PER_MIN && (this.#lastAskAt ?? -Infinity) < landedAt;
    const input = { ...situation, now, lastAskAt: freshArrival ? null : this.#lastAskAt, routeSince: d.routeSince?.() ?? null };
    if (!once) {
      if (!this.#allowed(situation.situation, situation.fixAt, situation.arrivedAt)) return this.#wait('the first try needs standing still or on foot');
      reason = needAsk({ ...input, hurry: this.#tries.length < URGENT_PER_MIN });
      // a reading that was asked for and never came is still wanted, also where nothing new would ask for one
      if (!reason && this.#owed && situation.situation !== 'quantum' && now - (this.#lastAskAt ?? 0) >= UNSURE_MS) reason = 'again' as AskReason;
      if (reason && this.#goodEnough(reason, situation)) reason = null;
      if (!reason) {
        this.#unblock();
        this.#inGame = null;
        if (this.#pause) this.#pause.why = NOTHING;
        if (this.#waiting !== NOTHING) this.note((this.#waiting = NOTHING));
        return;
      }
      // an arrival since the unanswered try is its own reason
      if (now < this.#retryAt) return;
      if (now < this.#restUntil) return this.#wait('resting after a broken try');
      const soonest = this.#soonest(reason, situation);
      if (now < soonest) return this.#wait('asked a short while ago');
    }

    const flying = situation.situation === 'flying' || situation.situation === 'space';
    // nothing to see the chat box by: on its own only where a stray key does least. The player's own key is their order.
    // in the seat, landed or standing still; on foot (Ctrl is prone there) only while the chat has answered this session
    const safe = situation.situation === 'standing' || (situation.situation === 'foot' && this.#answered);
    if (!once && !safe && !d.chatLearned()) return this.#wait(NOT_LEARNED);
    const takeOff = !once && !this.#answered && flying;
    const other = d.otherApp?.();
    if (other) return this.#wait(other);
    const onFoot = situation.situation === 'foot';
    const hurry = !once && due;
    // on foot and not known: still in every way, the mouse too
    const facts = { now, gameInFront: inFront, keyHeld, lastKeyAt: hurry && !(onFoot && !d.chatLearned()) ? this.#lastPressAt : this.#lastKeyAt, quietMs: takeOff ? TAKE_OFF_QUIET_MS : onFoot && !once ? FOOT_STILL_MS : hurry && !(this.#lastBrokenAt !== null && now - this.#lastBrokenAt < BROKEN_WINDOW_MS) ? DUE_QUIET_MS : QUIET_MS, open: this.#watch.open(now), capsLock: d.keys.capsLock(), ...seen };
    // their own order: a guessed screen or chat, a pause, a fight or the gear don't count
    if (once) Object.assign(facts, { open: this.#ownLine?.typedAt != null ? 'chat' : null, quietMs: 0, lastFightAt: null, landing: false });
    const bad = badMoment({ ...facts, clipboardSafe: true });
    if (bad) return this.#wait(WAITING[bad] ?? bad);
    // the player's own key is their own choice of moment
    const justOut = landedAt !== null && now - landedAt < ARRIVAL_MS && (situation.fixAt === null || situation.fixAt < landedAt);
    const swayed = justOut && this.#swayed?.arrival === landedAt ? this.#swayed!.times : 0;
    const steady = justOut ? (swayed ? this.#isSettled : this.#isEven) : hurry && situation.situation !== 'space' && overLimit(situation.position) ? this.#isSteadyShort : this.#isSteady;
    const busy = once ? null : busyWith({ now, aboard: !onFoot, ship: seen.ship, steady, away: situation.situation === 'space' ? { arrivedAt: situation.arrivedAt, steadyLong: this.#isSteadyLong, lastInputAt: this.#lastKeyAt } : undefined, turret: seen.turret, gunInHand: seen.gunInHand, lastFightAt: seen.lastFightAt, lastShotAt: this.#lastShotAt });
    if (busy) return this.#wait(busy);
    // looked at last: reading the clipboard is only worth it when everything else is right
    const saved = d.saveClipboard();
    if (!saved) return this.#wait(CLIPBOARD_WAIT);

    this.#waiting = '';
    this.#unblock();
    this.#inGame = null;
    if (this.#pause) {
      this.#count.used++;
      this.#pause = null;
    }
    this.note(`asked (${once ? 'own key, ' : ''}${situation.situation})`);
    this.#careful = false;
    this.#count.tries++;
    this.#busy = true;
    this.#onceUntil = 0;
    const before = this.#lastAskAt;
    this.#lastAskAt = now;
    if (takeOff) {
      this.#triedFlying = true;
      this.#triedArrival = situation.arrivedAt;
    }
    this.#tries.push(now);
    if (onFoot) this.#lastFootAskAt = now;
    try {
      const result = await this.#ask(saved, once || safe, once ? undefined : seen.ship, justOut ? this.#even.rate : null);
      if (result === 'early') {
        // the game answered, with the place from before the jump: again in a moment
        this.#lastAskAt = before;
        this.#retryAt = d.now() + RETRY_MS;
        this.#broken = 0;
      } else if (result === 'swayed' && justOut && swayed < SWAYED_AGAIN) {
        // the ship, not the player: no rest, but 3 s of calm flight first
        this.#swayed = { arrival: landedAt!, times: swayed + 1 };
        this.#settled.next(undefined, 0);
        this.#isSettled = false;
        this.#count.broken++;
        this.#owed = true;
        this.#lastAskAt = before;
      } else if (result === 'interrupted' || result === 'swayed' || result === 'away') {
        this.#lastBrokenAt = d.now();
        // the player broke it off: left alone for 20 s, after three in a row for two minutes
        this.#count.broken++;
        this.#brokenAt = d.now();
        this.#owed = true;
        this.#lastFootAskAt = null;
        // no reading came of it: the gap since the try before counts, the rest is what holds it back
        this.#lastAskAt = before;
        this.#restUntil = d.now() + (++this.#broken >= BROKEN_IN_A_ROW ? BROKEN_AGAIN_MS : BROKEN_REST_MS);
      } else {
        this.#broken = 0;
      }
    } finally {
      this.#busy = false;
      this.#ownUntil = d.now();
    }
  }

  /** In flight the carried position does: no need to type for a better one. */
  #goodEnough(reason: AskReason, s: Pick<AskInput, 'situation' | 'position'>): boolean {
    if (this.#owed || (reason !== 'loose' && reason !== 'space') || !s.position) return false;
    return s.position.error < Math.max(GOOD_M, GOOD_OF_HEIGHT * s.position.height);
  }

  /** The earliest time the next try of its own may be made. */
  #soonest(reason: AskReason, s: Pick<AskInput, 'situation' | 'position' | 'arrivedAt' | 'fixAt'>): number {
    // after a broken try only the rest counts
    if (this.#broken > 0) return 0;
    // no position, or none since a jump ended: never held back by the flying gap, whatever the reason is called
    if (!s.position || (s.arrivedAt !== null && s.fixAt !== null && s.arrivedAt > s.fixAt)) return 0;
    if (s.situation === 'foot') return this.#lastFootAskAt === null ? 0 : this.#lastFootAskAt + FOOT_AT_MOST_MS;
    const flying = s.situation === 'flying' || s.situation === 'space';
    return flying && reason !== 'arrived' && this.#lastAskAt !== null ? this.#lastAskAt + FLYING_EVERY_MS : 0;
  }

  /** Down for long with the ship doing the same all that time; never a key that types or changes what we press. */
  #stuckKeys(now: number): number[] {
    const held = this.#d.keys.heldKeys?.();
    if (!held) return [];
    for (const vk of this.#holds.keys()) if (!held.includes(vk)) this.#holds.delete(vk);
    if (!held.length) return [];
    const ship = this.#d.moment(now).ship;
    const stuck: number[] = [];
    for (const vk of held) {
      const h = this.#holds.get(vk);
      if (!h || (h.ship && ship && !unchanged(h.ship, ship))) this.#holds.set(vk, { since: now, ship });
      else if (now - h.since >= STUCK_MS && !alwaysCounts(vk)) {
        stuck.push(vk);
        if (!h.said) this.note(`held over 20 s with nothing happening, not counted: ${keyKind(vk)}`);
        h.said = true;
      }
    }
    return stuck;
  }

  /** `free` = now when no key is down in the game; a gap is counted when it ends. */
  #gap(free: number | null, now: number): void {
    if (free !== null) return void (this.#freeSince ??= now);
    if (this.#freeSince === null) return;
    const length = now - this.#freeSince;
    this.#freeSince = null;
    GAPS_MS.forEach((ms, i) => length >= ms && this.#gaps[i]++);
  }

  #summarise(now: number): void {
    const c = this.#count;
    const step = this.#tickAt === null ? 0 : Math.min(now - this.#tickAt, 1000);
    this.#tickAt = now;
    this.#countSince ??= now;
    const why = this.#stopped ? 'stopped' : this.#blocked?.why;
    if (why && why !== 'switched off') c.waited.set(why, (c.waited.get(why) ?? 0) + step);
    if (now - this.#countSince < SUMMARY_MS) return;
    this.#countSince = now;
    const waited = [...c.waited].filter(([, ms]) => ms >= 500).map(([w, ms]) => `${w} ${Math.round(ms / 1000)} s`);
    const passed = [...c.passed].map(([w, n]) => `${w} ${n}`).join(', ') || 'none';
    const due = c.dueMs ? `, due ${Math.round(c.dueMs / 1000)} s, calm one-second pauses while due ${c.pauses}, used ${c.used}, passed by: ${passed}` : '';
    if (c.tries || waited.length || c.dueMs) this.note(`last minute: tries ${c.tries}, answered ${c.answered}, not sent ${c.notSent}, broken by the player ${c.broken}, waited: ${waited.join(', ') || 'nothing'}${due}, gaps of ${GAPS_MS.join('/')} ms: ${this.#gaps.join('/')}`);
    this.#gaps.fill(0);
    this.#count = newCount();
  }

  /** For the minute line: how long a reading was due, and the calm pauses in that time that went by. */
  #account(due: boolean, free: boolean, now: number): void {
    if (due && this.#dueSince !== null) this.#count.dueMs += Math.min(1000, now - this.#dueTick);
    this.#dueSince = due ? (this.#dueSince ?? now) : null;
    this.#dueTick = now;
    const calm = due && free && (this.#lastPressAt === null || now - this.#lastPressAt >= DUE_QUIET_MS);
    if (calm) {
      if (!this.#pause) {
        this.#pause = { why: '' };
        this.#count.pauses++;
      }
    } else if (this.#pause) {
      const why = this.#pause.why || 'waiting its turn';
      this.#count.passed.set(why, (this.#count.passed.get(why) ?? 0) + 1);
      this.#pause = null;
    }
  }

  #wait(why: string): void {
    this.#block(why);
    this.#remember();
    if (this.#pause) this.#pause.why = why;
    if (this.#arrival && !this.#arrival.told) this.#arrival.waited.add(why);
    if (why === this.#waiting) return;
    this.#waiting = why;
    const kinds = why === CLIPBOARD_WAIT ? this.#d.clipboardKinds?.() : '';
    this.note(`waiting: ${why}${kinds ? ` (${kinds})` : ''}`);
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

  /** What is in the way inside the game is kept for the settings; a guess that outlives its ten seconds is a fault. */
  #remember(): void {
    const b = this.#blocked;
    if (!b || b.why === NOT_IN_FRONT) return;
    this.#inGame = { why: b.why, since: b.since };
    if (!b.fault && SEEMS[b.why] && this.#dueSince !== null && this.#d.now() - Math.max(b.since, this.#dueSince) > MENU_WAIT_MS) {
      b.fault = true;
      this.note(`fault: a guess has held a due reading for over 10 s: ${b.why}`);
    }
  }

  #unblock(): void {
    if (this.#blocked?.said) this.#d.status('');
    this.#blocked = null;
  }

  /** `rate`: just out of a jump, the ship may go on speeding up or slowing at this; null = it may not. */
  async #ask(saved: Saved, blind: boolean, from?: ShipSample, rate: number | null = null): Promise<'interrupted' | 'swayed' | 'away' | 'early' | void> {
    const d = this.#d;
    const restore = () => {
      if (saved.restore() === false) this.note('the clipboard did not come back as it was');
    };
    const began = d.now();
    let by = '';
    // the ship changing what it does while we type is the player at a stick we can't see
    const moved = () => {
      const ship = from && d.moment(d.now()).ship;
      return !!ship && (rate === null ? !unchanged(from, ship) : !stillEven(from, rate, ship, d.now() - began));
    };
    // a key that doesn't count must not break the try off either
    const stuck = this.#stuck;
    const keys = !stuck.length ? d.keys : {
      ...d.keys,
      anyHeld: (except: readonly number[] = []) => d.keys.anyHeld([...except, ...stuck]),
      mouseHeld: () => [1, 2, 4, 5, 6].some((vk) => !stuck.includes(vk) && d.keys.down(vk)),
    };
    const learned = d.chatLearned();
    const result = await sendShowLocation({ ...keys, moved }, (w) => (by = w), blind);
    this.note(`typed in ${d.now() - began} ms${result !== 'typed' ? ', not to the end' : by ? `, sent although: ${by}` : ''}`);
    // After our own write the clipboard holds the command: anything newer is the game's answer or the player's own.
    const giveBack = () => {
      const now = d.readClipboard();
      // empty: the game clears it before it writes, and then nothing of anybody's is there
      if (now === '/showlocation' || (now === '' && d.clipboardEmpty())) restore();
      d.ignoreClipboard();
    };
    if (result !== 'typed') {
      giveBack();
      this.#count.notSent++;
      this.#last = { at: d.now(), result: 'not sent' };
      if (result === 'not learned') {
        // the box was thought known and is not (another resolution, a screen that can't be read): wait to stand still
        this.#count.tries--;
        this.note('chat box not known here: nothing typed');
        return;
      }
      if (result === 'unseen') {
        this.#owed = true;
        this.#last = { at: d.now(), result: 'no answer' };
        return this.#stop('chat box not seen, nothing pasted');
      }
      if (result === 'interrupted' || result === 'away') {
        this.note(result === 'away' ? 'interrupted, the game is not in front: nothing more pressed, the chat may be open' : `interrupted (${by || 'a key, another window or a copy'}), not sent`);
        return result === 'interrupted' && by === 'steering' ? 'swayed' : result;
      }
      this.#stopped = true;
      this.note(result === 'layout' ? 'stopped: no paste key on this keyboard layout' : 'stopped: the key presses were refused');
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
        this.#last = { at: d.now(), result: 'no answer' };
        this.note('try dropped: something else was copied');
        return;
      }
      const taken = d.take(p, d.now() - ANSWER_POLL_MS / 2) !== false;
      restore();
      d.ignoreClipboard();
      d.chatLesson();
      this.#answered = true;
      this.#owed = false;
      this.#broken = 0;
      this.#watch.proven();
      this.#clearFailures();
      this.#everAnswered = true;
      this.#count.answered++;
      d.status('');
      this.#last = { at: d.now(), result: 'answered' };
      this.note(`answered after ${waited + ANSWER_POLL_MS} ms${learned ? '' : ', chat box lesson'}`);
      if (!taken) {
        this.note('that was the place from before the jump: asking again');
        return 'early';
      }
      const a = this.#arrival;
      if (a && !a.told && d.now() - a.at < ARRIVAL_MS) {
        this.note(`position ${d.now() - a.at} ms after the jump, waited for ${[...a.waited].join(', ') || 'nothing'}`);
        a.told = true;
      }
      return;
    }
    giveBack();
    this.#owed = true;
    this.#last = { at: d.now(), result: 'no answer' };
    this.#stop('no answer');
  }
}
