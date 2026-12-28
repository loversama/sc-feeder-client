/**
 * The website's map over the game, on the player's own key (Windows, borderless or windowed game). A tap opens it to be
 * looked at, and the next tap closes it. Held, it takes the focus, which frees the mouse pointer; only the player's own
 * hold or click ever does that. An ordinary window, and closing it hands the keyboard back. Nothing is sent to
 * the game, no Escape and no other key, and the key is only read, never taken from the game or another program. No
 * window exists before the first opening.
 */
import { mapLook, HOLD_MS, type Front, type MapKeyProblem } from '../../../shared/location/map-key';

export type OverlayWindow = {
  showInactive(): void;
  hide(): void;
  focus(): void;
  blur(): void;
  destroy(): void;
  isFocused(): boolean;
  isVisible(): boolean;
  isDestroyed(): boolean;
};
export type MapOverlayDeps = {
  running(): boolean;
  down(vk: number): boolean;
  /** Who is in front; the map's own window counts as 'map'. */
  front(): Front;
  /** A program has the screen to itself: no window can be drawn over it. */
  fullScreen(): boolean;
  /** The key the settings give (mapKeyFor). */
  key(): { vk: number; problem: MapKeyProblem };
  create(): OverlayWindow;
  note(problem: MapKeyProblem): void;
  /** The map has the focus and the player is in one of its text fields: the key is that text's. */
  typing(): boolean;
  /** The focus was asked for (for the trial: whether Windows gave it). */
  focusAsked?(): void;
  /** The map had the focus and has been closed. */
  closed?(): void;
  now(): number;
};

export class MapOverlay {
  private win: OverlayWindow | null = null;
  private keyDown = false;
  /** The press under way: since when, whether it opened the map, whether it has asked for the focus. */
  private press: { at: number; opened: boolean; held: boolean } | null = null;
  private keyProblem: MapKeyProblem = '';
  private clicked = false;
  private hiddenAt = 0;
  private awaySince = 0;

  constructor(private readonly deps: MapOverlayDeps) {}

  private state(): 'none' | 'hidden' | 'shown' {
    if (!this.win || this.win.isDestroyed()) return 'none';
    return this.win.isVisible() ? 'shown' : 'hidden';
  }

  /** Many times a second: a tap of the key is short. */
  look(): void {
    const now = this.deps.now(), running = this.deps.running(), { vk, problem } = this.deps.key();
    // (said when it changes, so that what else was noted stays)
    if (problem !== this.keyProblem) this.deps.note((this.keyProblem = problem));
    const down = running && !!vk && this.deps.down(vk);
    const pressed = down && !this.keyDown;
    this.keyDown = down;
    let window = this.state();
    // no window in front is looked at while there is nothing to decide
    if (window === 'none' && !pressed && !this.press) return;
    const front = this.deps.front();
    if (front === 'map') this.clicked = true;
    if (pressed && front !== 'other' && !(front === 'map' && this.deps.typing())) {
      const opened = window !== 'shown';
      if (opened && !this.open()) return;
      this.press = { at: now, opened, held: false };
      window = this.state();
    }
    if (this.press) {
      const long = now - this.press.at >= HOLD_MS;
      if (!down) {
        const close = !this.press.opened && !this.press.held && !long;
        this.press = null;
        if (close) return this.close();
      } else if (long && !this.press.held) {
        this.press.held = true;
        if (front !== 'map' && window === 'shown') {
          this.win!.focus();
          this.deps.focusAsked?.();
        }
      }
    }
    const todo = mapLook({ now, running, on: !!vk, front, window, clicked: this.clicked, hiddenAt: this.hiddenAt, awaySince: this.awaySince });
    this.awaySince = todo.awaySince;
    if (todo.destroy) this.drop();
    else if (todo.hide) this.close();
  }

  private open(): boolean {
    if (this.deps.fullScreen()) {
      this.deps.note('fullscreen');
      return false;
    }
    this.deps.note('');
    if (this.state() === 'none') this.win = this.deps.create();
    this.clicked = false;
    this.awaySince = 0;
    this.win!.showInactive();
    return true;
  }

  /** Giving up the focus first: Windows then hands it to the window below, the game. */
  private letGo(): boolean {
    const focused = !!this.win && !this.win.isDestroyed() && this.win.isFocused();
    if (focused) this.win!.blur();
    return focused;
  }

  private close(): void {
    if (!this.win || this.win.isDestroyed()) return;
    const hadFocus = this.letGo();
    this.win.hide();
    this.press = null;
    this.hiddenAt = this.deps.now();
    this.awaySince = 0;
    if (hadFocus) this.deps.closed?.();
  }

  private drop(): void {
    if (this.win && !this.win.isDestroyed()) {
      this.letGo();
      this.win.destroy();
    }
    this.win = null;
    this.press = null;
    this.awaySince = 0;
  }

  stop(): void {
    this.drop();
  }
}
