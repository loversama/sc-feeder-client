/**
 * The highest g since you got into the ship. The game sends a highest of its own, but keeps it with the ship: it outlives
 * landing and leaving, so after one crash (1,000 g and more) it would say the same for as long as the ship exists. Its value
 * counts only once it rises while you are aboard; it also catches the peaks between two readings.
 */
export type HighestG = { key: string; games: number | null; highest: number };

/** `key`: who and which ship, null outside a ship. `games`: the game's own highest. */
export function stepHighestG(was: HighestG | null, key: string | null, g: number | null, games: number | null): HighestG | null {
  if (key === null) return null;
  const now = Math.abs(g ?? 0);
  // another ship, or the game counting anew
  if (!was || was.key !== key || (games !== null && was.games !== null && games < was.games - 0.001)) return { key, games, highest: now };
  const rose = games !== null && was.games !== null && games > was.games + 0.001;
  return { key, games: games ?? was.games, highest: Math.max(was.highest, now, rose ? games : 0) };
}
