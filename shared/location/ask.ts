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
/** Out of a ship: the second reading this long after the first, so that the two show which way the player walks. */
export const FOOT_SECOND_MS = 15_000;
/** Flying at a body: too loose beyond this many metres, or this share of the height, whichever is more. */
export const LOOSE_METRES = 500;
export const LOOSE_OF_HEIGHT = 0.05;
/** Decoupled and faster than this, m/s, the nose no longer says where the ship goes: readings have to. */
export const DECOUPLED_SPEED = 20;

/** Somebody is waiting for a reading (a route, a lost position): no further apart than this, whatever was picked. */
export const URGENT_GAP_MS = 5000;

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
  /** A route wants a reading newer than this (a step begun, "Getting your position"); null = none does. */
  routeSince?: number | null;
  /** May a waiting route or lost position be asked for sooner than the gap? Not after a try without an answer. */
  hurry?: boolean;
  /** Flying switched to decoupled, faster than DECOUPLED_SPEED. Not known counts as coupled. */
  decoupled?: boolean;
  /** Readings since the player left a ship; null or absent = they were in none. */
  footFixes?: number | null;
};

export type AskReason = 'first' | 'arrived' | 'standing' | 'loose' | 'lost' | 'space' | 'foot' | 'route';

/** Is somebody waiting for this one? */
export function urgentAsk(i: AskInput): 'route' | 'lost' | 'foot' | null {
  if (i.routeSince !== undefined && i.routeSince !== null && (i.fixAt === null || i.fixAt < i.routeSince)) return 'route';
  if (i.situation === 'foot' && !i.inTown && i.footFixes === 0) return 'foot';
  if (i.situation === 'foot' && !i.inTown && i.footFixes === 1 && i.fixAt !== null && i.now - i.fixAt >= FOOT_SECOND_MS) return 'foot';
  if (i.fixAt === null || i.position) return null;
  return i.situation === 'foot' || i.situation === 'quantum' ? null : 'lost';
}

export const clampGap = (s: unknown) => (typeof s === 'number' && Number.isFinite(s) ? Math.min(MAX_GAP_S, Math.max(MIN_GAP_S, Math.round(s))) : MAX_GAP_S);

export function needAsk(i: AskInput): AskReason | null {
  if (i.liveSince === null || i.now - i.liveSince < FIRST_AFTER_MS) return null;
  const urgent = i.hurry ? urgentAsk(i) : null;
  if (i.lastAskAt !== null && i.now - i.lastAskAt < (urgent ? URGENT_GAP_MS : clampGap(i.gapS) * 1000)) return null;
  if (i.situation === 'quantum') return null;
  // one first reading also in a station or city, none after it there
  if (i.fixAt === null) return 'first';
  if (urgentAsk(i) === 'route') return 'route';
  if (i.situation === 'foot' && i.inTown) return null;
  if (i.arrivedAt !== null && i.arrivedAt > i.fixAt) return 'arrived';
  switch (i.situation) {
    case 'standing':
      // a ship that stands so long that its position has ended is asked again
      if (!i.position) return 'lost';
      // one reading where it stands, then none until it moves
      return i.standingSince !== null && i.fixAt < i.standingSince ? 'standing' : null;
    case 'foot':
      return urgentAsk(i) === 'foot' || i.now - i.fixAt >= FOOT_EVERY_MS ? 'foot' : null;
    case 'flying':
      if (!i.position) return 'lost';
      if (i.decoupled && i.now - i.fixAt >= clampGap(i.gapS) * 1000) return 'loose';
      return i.position.error > Math.max(LOOSE_METRES, LOOSE_OF_HEIGHT * i.position.height) ? 'loose' : null;
    case 'space':
      if (!i.position) return 'lost';
      // telemetry has no direction out here: two readings close together show it, so as often as the player allows
      return i.now - i.fixAt >= clampGap(i.gapS) * 1000 ? 'space' : null;
  }
}
