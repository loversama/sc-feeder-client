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

/** The ship you left, as somebody still aboard sends it now. Only when the server says it is that very ship. */
export type LiveShip = {
  /** Their vehicle section (read with buildShip). */
  vehicle: Record<string, unknown>;
  /** Who is aboard and shares it; '' = seat or role not known. */
  crew: { name: string; seat: string; role: string }[];
  /** Whose telemetry a click opens; null = nobody's can be (party only). */
  person: { userId: string; username: string; org: string; ship: string; receivedAt: string } | null;
};
