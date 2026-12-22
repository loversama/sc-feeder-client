/**
 * Who sits in one ship on a live board. The server says so (`shipKey`, opaque and different for every viewer): a board
 * carries the keys when it is opened, `telemetryBoardShips` sends them again when they change, and live updates do not
 * carry them. The ship's name proves nothing: two people can each fly their own Origin 600i.
 */
import type { Row } from '../../../../shared/telemetry/live-model';

export type ShipKeys = Record<string, string | null>;

export const shipKeysOf = (players: Array<{ userId: string; shipKey?: string | null }>): ShipKeys =>
  Object.fromEntries(players.map((p) => [p.userId, p.shipKey ?? null]));

/** Crews: same key and same ship class (somebody who just changed ships still has the old key for a moment). No key: alone. */
export function groupByShip(rows: Row[], keys: ShipKeys): Array<{ key: string; members: Row[] }> {
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.ship) continue;
    const key = keys[r.id] ? `${keys[r.id]}-${r.ship.className}` : `one-${r.id}`;
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  return [...groups].map(([key, members]) => ({ key, members }));
}
