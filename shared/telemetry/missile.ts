/**
 * The missile lamp, one rule for everything that speaks of it. The game sends only a level and whether it flashes:
 * MAJOR_FLASHING for about 2 s on a real hit, MAJOR_ON (steady) also for half a minute with nothing happening, and no
 * word what that means, no distance, no number. So only flashing is an alarm; steady is a warning for a moment, then a
 * lit lamp. Pure, no imports.
 */
export type MissileLamp = 'flashing' | 'on' | null;
export type MissileAlarm = 'incoming' | 'warning' | null;

/** So long a lamp that became steady while watched is said. */
export const WARNING_MS = 10_000;
/** Older data says nothing: whatever was shown goes. */
export const MISSILE_STALE_MS = 5_000;
/** An alarm in the overlay stays at least this long, so that a short one is not missed. */
export const SHOW_AT_LEAST_MS = 1_500;

/** From the annunciator as the game sends it; null = off or a lesser level. */
export function missileLamp(annunciator: unknown): MissileLamp {
  const s = String(annunciator ?? '');
  return !s.includes('MAJOR') ? null : /FLASH|BLINK/.test(s) ? 'flashing' : 'on';
}

export type MissileMemo = { lamp: MissileLamp; /** when it became steady while watched; null = it did not */ since: number | null };

/** `prev` null = this ship is seen for the first time (or again after a gap): a lamp already steady is no news. */
export function stepMissile(prev: MissileMemo | null, lamp: MissileLamp, at: number): MissileMemo {
  return { lamp, since: lamp !== 'on' || !prev ? null : prev.lamp === 'on' ? prev.since : at };
}

export const missileAlarm = (m: MissileMemo, at: number): MissileAlarm =>
  m.lamp === 'flashing' ? 'incoming' : m.since !== null && at - m.since < WARNING_MS ? 'warning' : null;

export type MissileShown = { /** since when each is shown */ from: Record<string, number>; /** when to look again; null = nothing ends by itself */ next: number | null };

/** The overlay rows with a missile coming. A row that is not in `lamps` (left the ship, gone, not live) is off at once. */
export function stepShown(prev: MissileShown | null, lamps: Record<string, MissileLamp>, now: number, heardAt: number): MissileShown {
  const from: Record<string, number> = {};
  let next: number | null = null;
  const fresh = now - heardAt < MISSILE_STALE_MS;
  for (const [key, lamp] of Object.entries(lamps)) {
    const coming = lamp === 'flashing' && fresh;
    const since = prev?.from[key] ?? (coming ? now : null);
    if (since === null || (!coming && now - since >= SHOW_AT_LEAST_MS)) continue;
    from[key] = since;
    const ends = coming ? heardAt + MISSILE_STALE_MS : since + SHOW_AT_LEAST_MS;
    next = next === null ? ends : Math.min(next, ends);
  }
  return { from, next };
}

/** So many lines an hour at most. */
export const LOG_LINES_AN_HOUR = 20;

/**
 * For the app's log, to learn what the game means by the lamp: each change, as the state and how long it stood.
 * Nothing else goes in, and only the game's own words for a level do.
 */
export function missileLog(write: (line: string) => void) {
  let was: string | null = null;
  let since = 0;
  let written: number[] = [];
  return (annunciator: unknown, now: number): void => {
    const word = String(annunciator ?? '').replace(/^ANNUNCIATOR_STATE_/, '');
    const state = /^[A-Z_]{1,30}$/.test(word) ? word : 'none';
    if (state === was) return;
    written = written.filter((t) => now - t < 3_600_000);
    if (was !== null && written.length < LOG_LINES_AN_HOUR) {
      written.push(now);
      write(`Missile lamp: ${was} for ${Math.round((now - since) / 100) / 10} s, then ${state}`);
    }
    was = state;
    since = now;
  };
}
