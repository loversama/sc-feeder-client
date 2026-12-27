/**
 * Is a new /showlocation needed? By need, not by the clock: asked when the carried-on position has become too loose or
 * something happened that telemetry cannot follow. Pure. Starting values, to be tuned with real flights.
 */

/** Telemetry live this long before the first one. */
export const FIRST_AFTER_MS = 25_000;
export const MIN_GAP_S = 10;
export const MAX_GAP_S = 30;
/** On foot telemetry says nothing about movement. */
export const FOOT_EVERY_MS = 30_000;
/** Open space: no usable direction, so seldom. */
export const SPACE_EVERY_MS = 120_000;
/** In open space, too loose beyond this many metres. */
export const SPACE_LOOSE_METRES = 10_000;
/** Flying at a body: too loose beyond this many metres, or this share of the height, whichever is more. */
export const LOOSE_METRES = 500;
export const LOOSE_OF_HEIGHT = 0.05;

export type Situation = 'standing' | 'flying' | 'space' | 'foot' | 'quantum';

export type AskInput = {
  now: number;
  /** The smallest time between two, seconds (the player's pick, 10..30). */
  gapS: number;
  liveSince: number | null;
  lastAskAt: number | null;
  /** The last real reading of this session. */
  fixAt: number | null;
  /** The carried-on position; null when it has ended or there is none. `error` is the carrying's own, in metres. */
  position: { error: number; height: number } | null;
  situation: Situation;
  /** Since when the ship stands (landed, docked, not moving). */
  standingSince: number | null;
  /** When the last quantum jump ended. */
  arrivedAt: number | null;
  /** On foot inside a known station or city. */
  inTown: boolean;
};

export type AskReason = 'first' | 'arrived' | 'standing' | 'loose' | 'lost' | 'space' | 'foot';

export const clampGap = (s: unknown) => (typeof s === 'number' && Number.isFinite(s) ? Math.min(MAX_GAP_S, Math.max(MIN_GAP_S, Math.round(s))) : MAX_GAP_S);

export function needAsk(i: AskInput): AskReason | null {
  if (i.liveSince === null || i.now - i.liveSince < FIRST_AFTER_MS) return null;
  if (i.lastAskAt !== null && i.now - i.lastAskAt < clampGap(i.gapS) * 1000) return null;
  if (i.situation === 'quantum') return null;
  // one first reading also in a station or city, none after it there
  if (i.fixAt === null) return 'first';
  if (i.situation === 'foot' && i.inTown) return null;
  if (i.arrivedAt !== null && i.arrivedAt > i.fixAt) return 'arrived';
  switch (i.situation) {
    case 'standing':
      // a ship that stands so long that its position has ended is asked again
      if (!i.position) return 'lost';
      // one reading where it stands, then none until it moves
      return i.standingSince !== null && i.fixAt < i.standingSince ? 'standing' : null;
    case 'foot':
      return i.now - i.fixAt >= FOOT_EVERY_MS ? 'foot' : null;
    case 'flying':
      if (!i.position) return 'lost';
      return i.position.error > Math.max(LOOSE_METRES, LOOSE_OF_HEIGHT * i.position.height) ? 'loose' : null;
    case 'space':
      if (!i.position) return 'lost';
      if (i.position.error > SPACE_LOOSE_METRES) return 'loose';
      return i.now - i.fixAt >= SPACE_EVERY_MS ? 'space' : null;
  }
}
