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

/** A missing heading is waited out this long, so that the compass does not blink when one frame is short of it. */
export const HEADING_GAP_MS = 3000;

/** A number as the game sends it; null when there is none (FLT_MAX is its "no reading"). */
const reading = (x: unknown) => (x !== undefined && x !== null && x !== '' && Math.abs(Number(x)) < 1e9 ? Number(x) : null);

/**
 * A ship's heading as anybody may be shown it, from one frame of its instruments: your own, or somebody else's (every
 * app version sends the raw value, so whoever shows it decides here). 0..360, null = no compass.
 */
export function instrumentHeading(instruments: Record<string, unknown>, quantum: boolean): number | null {
  const h = headingToTrust({ heading: reading(instruments.heading), altitude: reading(instruments.altitude), radarAltitude: reading(instruments.radar_altitude), ageMs: 0, quantum, sameMs: 0 });
  return h === null ? null : ((h % 360) + 360) % 360;
}

const last = new Map<string, { heading: number; at: number }>();

/** `heading` of the ship `key` in the frame read at `at`, or the one from just before where this frame has none. */
export function heldHeading(key: string, heading: number | null, at: number, quantum: boolean): number | null {
  if (quantum) {
    last.delete(key);
    return null;
  }
  if (heading !== null) {
    if (last.size > 500) last.clear();
    last.set(key, { heading, at });
    return heading;
  }
  const seen = last.get(key);
  return seen && at >= seen.at && at - seen.at < HEADING_GAP_MS ? seen.heading : null;
}
