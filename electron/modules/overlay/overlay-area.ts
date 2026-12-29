/**
 * The rectangle the overlays stand in: the screen picked by hand, else the game's own picture wherever its window is,
 * else the primary screen. The compass and the place names go by the same rule.
 */
import { screen } from 'electron';
import { compassArea, type Rect } from '../location/compass-place';
import { gameWindow } from '../location/game-window';
import { isGameRunning } from '../game-state';

/** Where the game was last seen: minimised, its overlays stay where they were. */
let seen: Rect | null = null;

export function overlayArea(chosen: number): Rect {
  if (!isGameRunning()) seen = null;
  else {
    const game = gameWindow(Date.now());
    if (game && !game.hidden) seen = screen.screenToDipRect(null, game.area);
  }
  return compassArea(screen.getAllDisplays(), screen.getPrimaryDisplay(), chosen, seen);
}

/** Onto a screen with another scaling the first call sizes by the old one. */
export function putAt(w: Electron.BrowserWindow, to: Electron.Rectangle): void {
  w.setBounds(to);
  w.setBounds(to);
}
