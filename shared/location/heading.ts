/**
 * Whether the game's compass heading can be believed. Away from planets and moons the game goes on sending the last
 * heading while the ship turns; there it has neither altitude nor radar altitude. No imports.
 */

/** A frame older than this says nothing about where the nose is now. */
export const HEADING_FRESH_MS = 2000;
/** The very same value this long, flying faster than `FROZEN_SPEED` m/s, is a stuck one: a real nose never holds that still. */
export const FROZEN_MS = 3000;
export const FROZEN_SPEED = 50;

export type HeadingFacts = {
  /** As sent; null when the game sent none. */
  heading: number | null;
  /** The two heights of the same frame; null when it has none. */
  altitude: number | null;
  radarAltitude: number | null;
  /** Age of that frame. */
  ageMs: number;
  quantum: boolean;
  /** How long `heading` has been exactly this value while faster than `FROZEN_SPEED`. */
  sameMs: number;
};

export function headingToTrust(f: HeadingFacts): number | null {
  if (f.quantum || f.ageMs >= HEADING_FRESH_MS || f.sameMs >= FROZEN_MS) return null;
  return f.altitude === null && f.radarAltitude === null ? null : f.heading;
}
