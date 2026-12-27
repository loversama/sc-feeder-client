/**
 * Is this a good moment to type into the game? Pure. A bad moment is waited out; nothing is queued.
 *
 * The game says nothing about its chat or open screens, so those are followed by the player's own key presses in the
 * game. That is a guess and can get out of step, which is why a try that brings no coordinates stops the whole thing.
 */

/** No key or mouse button for this long. */
export const QUIET_MS = 1500;
/** Right after a jump the position is wanted at once, and hands are rarely still for long while flying. */
export const ARRIVAL_QUIET_MS = 400;
/** After a sign of a fight. */
export const FIGHT_HOLD_MS = 30_000;

export const VK = { enter: 0x0d, escape: 0x1b, tab: 0x09, f1: 0x70, f2: 0x71, f4: 0x73, f11: 0x7a, f12: 0x7b, i: 0x49, grave: 0xc0, w: 0x57, a: 0x41, s: 0x53, d: 0x44, space: 0x20 } as const;
/** Flying and walking: somebody using these has no menu or map in the way. */
const MOVING: readonly number[] = [VK.w, VK.a, VK.s, VK.d, VK.space];
/** Keys whose presses change what typing would hit. */
export const WATCHED_KEYS: readonly number[] = Object.values(VK);

const CHAT_FORGET_MS = 60_000;
const CAMERA_FORGET_MS = 45_000;
/** After Escape or a menu or map key: they are pressed on every trip, so it only waits. */
export const MENU_WAIT_MS = 10_000;
/** A menu or map key with no sign yet that it was shut again is waited for this long. */
export const SCREEN_WAIT_MS = 60_000;

/** What is probably open in the game, from the keys pressed there. */
export class KeyWatch {
  #chatAt: number | null = null;
  #cameraAt: number | null = null;
  #menuKeyAt: number | null = null;
  /** The last menu or map key that may still have its screen open. */
  #screen: { vk: number; at: number } | null = null;
  /** The chat window is hidden (F12): Enter opens nothing and letters are key binds. */
  #hidden = false;
  #console = false;

  /** True when the press leaves it unknown whether the chat still opens: only the key that hides it. */
  press(vk: number, now: number): boolean {
    const flip = (at: number | null, forget: number) => (at !== null && now - at < forget ? null : now);
    // A menu or map key is only ever waited for a moment: whether it opened or shut something cannot be known.
    const menu = vk === VK.escape || vk === VK.f1 || vk === VK.f2 || vk === VK.i || vk === VK.f11 || vk === VK.tab;
    if (menu) this.#menuKeyAt = now;
    if (vk === VK.escape || MOVING.includes(vk)) this.#screen = null;
    else if (menu) this.#screen = this.#screen?.vk === vk ? null : { vk, at: now };
    if (vk === VK.enter) this.#chatAt = flip(this.#chatAt, CHAT_FORGET_MS);
    else if (vk === VK.escape) {
      this.#chatAt = null;
      this.#console = false;
    } else if (vk === VK.f12) this.#hidden = !this.#hidden;
    else if (vk === VK.grave) this.#console = !this.#console;
    else if (vk === VK.f4) this.#cameraAt = now;
    return vk === VK.f12;
  }

  /** A menu or map key was the last thing that opened something, and nothing has shown it shut. */
  get screenMaybeOpen(): boolean {
    return !!this.#screen;
  }

  /** The game says its menu has just shut. */
  screenShut(): void {
    this.#screen = null;
  }

  /** The game closed: chat shows again at the next start. */
  reset(): void {
    this.#chatAt = this.#cameraAt = this.#menuKeyAt = this.#screen = null;
    this.#hidden = this.#console = false;
  }

  open(now: number): 'chat' | 'hidden-chat' | 'console' | 'screen' | 'camera' | null {
    if (this.#hidden) return 'hidden-chat';
    if (this.#console) return 'console';
    if (this.#chatAt !== null && now - this.#chatAt < CHAT_FORGET_MS) return 'chat';
    if (this.#menuKeyAt !== null && now - this.#menuKeyAt < MENU_WAIT_MS) return 'screen';
    if (this.#screen && now - this.#screen.at < SCREEN_WAIT_MS) return 'screen';
    if (this.#cameraAt !== null && now - this.#cameraAt < CAMERA_FORGET_MS) return 'camera';
    return null;
  }
}

export type MomentInput = {
  now: number;
  gameInFront: boolean;
  keyHeld: boolean;
  lastKeyAt: number | null;
  /** How long without a key; QUIET_MS when not said. */
  quietMs?: number;
  open: ReturnType<KeyWatch['open']>;
  menu: boolean;
  down: boolean;
  lastFightAt: number | null;
  landing: boolean;
  jumping: boolean;
  capsLock: boolean;
  /** False when the clipboard holds something that could not be given back. */
  clipboardSafe: boolean;
};

export function badMoment(i: MomentInput): string | null {
  if (!i.gameInFront) return 'game not in front';
  if (i.menu) return 'in a menu';
  if (i.down) return 'downed';
  if (i.open) return i.open;
  if (i.keyHeld) return 'key held';
  if (i.lastKeyAt !== null && i.now - i.lastKeyAt < (i.quietMs ?? QUIET_MS)) return 'keys just used';
  if (i.jumping) return 'jump';
  if (i.landing) return 'landing';
  if (i.lastFightAt !== null && i.now - i.lastFightAt < FIGHT_HOLD_MS) return 'fight';
  if (i.capsLock) return 'caps lock';
  if (!i.clipboardSafe) return 'clipboard';
  return null;
}
