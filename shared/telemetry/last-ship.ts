/** The ship you left, as it was then. Kept on this PC, for your own page only. */
export type LastShip = {
  /** The vehicle section of the last frame aboard (read with buildShip). */
  vehicle: Record<string, unknown>;
  /** The place you left it, '' = not known. */
  place: string;
  /** Epoch ms. */
  leftAt: number;
  /** Epoch ms the game reported it destroyed; null = not reported. */
  destroyedAt: number | null;
};

/** "Destroyed" is said this long, then the ship is gone from the page. */
export const DESTROYED_SHOWN_MS = 5 * 60_000;
