/**
 * The website's map over the game, opened and closed by the player's own key (Windows, borderless or windowed game).
 * An ordinary window: it takes no focus until it is clicked, and closing it hands the keyboard back. Nothing is sent to
 * the game, no Escape and no other key, and the key is only read, never taken from the game or another program. No
 * window exists before the first opening.
 */
import { mapLook, type Front, type MapKeyProblem } from '../../../shared/location/map-key';

export type OverlayWindow = {
  showInactive(): void;
  hide(): void;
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
  /** The map had the focus and has been closed. */
  closed?(): void;
  now(): number;
};

export class MapOverlay {
  private win: OverlayWindow | null = null;
  private keyDown = false;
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
    const window = this.state();
    // no window in front is looked at while there is nothing to decide
    if (window === 'none' && !pressed) return;
    const front = this.deps.front();
    if (front === 'map') this.clicked = true;
    if (pressed && front !== 'other') return this.toggle();
    const todo = mapLook({ now, running, on: !!vk, front, window, clicked: this.clicked, hiddenAt: this.hiddenAt, awaySince: this.awaySince });
    this.awaySince = todo.awaySince;
    if (todo.destroy) this.drop();
    else if (todo.hide) this.close();
  }

  private toggle(): void {
    if (this.state() === 'shown') return this.close();
    if (this.deps.fullScreen()) return this.deps.note('fullscreen');
    this.deps.note('');
    if (this.state() === 'none') this.win = this.deps.create();
    this.clicked = false;
    this.awaySince = 0;
    this.win!.showInactive();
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
    this.awaySince = 0;
  }

  stop(): void {
    this.drop();
  }
}
