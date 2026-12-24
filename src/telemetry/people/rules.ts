/**
 * Where the Org and Party pages put their panels, when two panels become one, and when the page draws again.
 * No Vue in here.
 */
import { keepPlaces } from '../cams/rules/room';
import type { Mate, Tile } from '../cams/rules/tiles';

export const GAP = 8, MIN_W = 228, MIN_H = 540;
/** Side by side on a low, wide page that does not fit everybody: each this wide. */
const SIDE_W = 460;

/** The room a panel asks for: 1 for a person, 2 for a ship with its crew. */
export const unit = (t: Tile) => (t.ship && t.mates.length > 1 ? 2 : 1);

/**
 * `foot`: one person on foot and nobody else, their full view. `ship`: one person in a ship, that ship over the page.
 * `big`: one or two panels with a crewed ship among them fill the page. `rows`: rows of long panels.
 */
export type Wall = {
  mode: 'foot' | 'ship' | 'big' | 'rows';
  columns: number;
  rows: number;
  rowH: number;
  /** One column of the grid, in pixels (roughly: the grid shares the width itself). */
  unitW: number;
  sideways: boolean;
};

/** How many rows these panels make, `across` columns wide: a panel never splits, and none overtakes another. */
export function rowCount(units: number[], across: number): number {
  let rows = 0, left = 0;
  for (const u of units) {
    const need = Math.min(u, across);
    if (left < need) rows++, (left = across);
    left -= need;
  }
  return rows;
}

const share = (w: number, columns: number) => (w + GAP) / columns - GAP;
const fitting = (w: number, min: number) => Math.floor((w + GAP) / (min + GAP));

/**
 * `w`, `h`: the room for panels. `alone`: nothing else is on this page (not merely left over by a filter).
 * `upright`: the page is higher than wide (the room for panels alone can be wider than high in such a window).
 */
export function wallOf(tiles: Tile[], w: number, h: number, alone = tiles.length === 1, upright = h > w): Wall {
  const units = tiles.map(unit);
  const n = units.reduce((a, b) => a + b, 0);
  const page = { rows: 1, rowH: h, sideways: false };
  if (alone && tiles.length === 1 && tiles[0].mates.length === 1) return { ...page, mode: tiles[0].ship ? 'ship' : 'foot', columns: 1, unitW: w };
  if (tiles.length <= 2 && units.includes(2)) {
    // one above the other when the page is higher than wide
    if (tiles.length === 2 && upright) return { mode: 'big', columns: 1, rows: 2, rowH: Math.floor((h - GAP) / 2), unitW: w, sideways: false };
    return { ...page, mode: 'big', columns: n, unitW: share(w, n) };
  }
  // low and wide: one row, never a second one
  if (h < 560 && w > 1900) {
    const sideways = n > fitting(w, SIDE_W);
    return { ...page, mode: 'rows', columns: n || 1, unitW: sideways ? SIDE_W : share(w, n || 1), sideways };
  }
  const fit = Math.max(1, Math.min(w >= 2300 ? 6 : 5, fitting(w, MIN_W)));
  const wanted = Math.max(1, Math.ceil(n / fit));
  let columns = Math.max(1, Math.ceil(n / wanted));
  // a crewed ship that does not fit the rest of its row would add a row: a column more may save it
  while (columns < fit && rowCount(units, columns) > wanted) columns++;
  const rows = Math.max(1, rowCount(units, columns));
  const each = Math.floor((h + GAP) / rows) - GAP;
  // rows share the page while they stay high enough; else each is nearly the page, and the next looks in from below
  return { mode: 'rows', columns, rows, rowH: each >= MIN_H ? each : Math.max(MIN_H, h - 44), unitW: share(w, columns), sideways: false };
}

// ---- boarding and leaving ----

/** Which panel each person stands in, and since when the feed has said another one. */
export type Seats = { panel: Map<string, string>; waiting: Map<string, { to: string; since: number }> };
export const noSeats = (): Seats => ({ panel: new Map(), waiting: new Map() });
/** A new ship (or none) must hold this long before panels are joined or split. */
export const HOLD_MS = 3000;

/**
 * The panels to draw: the feed's, except that somebody who has just boarded or left stays where they were for
 * HOLD_MS. Everything shown is from the reading given: nobody is held who is no longer in it, and no ship is kept
 * that nobody aboard reports any more. `next`: when the first of those waiting is due, or null.
 */
export function settle(was: Seats, tiles: Tile[], now: number): { tiles: Tile[]; seats: Seats; next: number | null } {
  const at = new Map<string, Tile>();
  const mates = new Map<string, Mate>();
  for (const t of tiles) for (const m of t.mates) at.set(m.row.id, t), mates.set(m.row.id, m);
  const seats = noSeats();
  const byId = new Map(tiles.map((t) => [t.id, t]));
  let next: number | null = null;
  for (const [id, tile] of at) {
    const old = was.panel.get(id);
    let seat = tile.id;
    // their own panel on foot, or a ship that somebody else still reports
    if (old !== undefined && old !== tile.id && mates.get(id)!.person.state !== 'dead' && (old === id || byId.get(old)?.mates.some((m) => m.row.id !== id))) {
      const pending = was.waiting.get(id);
      const since = pending?.to === tile.id ? pending.since : now;
      if (now - since < HOLD_MS) {
        seat = old;
        seats.waiting.set(id, { to: tile.id, since });
        next = Math.min(next ?? Infinity, since + HOLD_MS);
      }
    }
    seats.panel.set(id, seat);
  }
  if (!seats.waiting.size) return { tiles, seats, next };
  const out: Tile[] = [];
  const held = [...seats.waiting.keys()];
  for (const t of tiles) {
    const stay = t.mates.filter((m) => seats.panel.get(m.row.id) === t.id);
    const back = held.filter((id) => seats.panel.get(id) === t.id).map((id) => mates.get(id)!);
    if (stay.length === t.mates.length && !back.length) out.push(t);
    // also when everybody aboard now is still shown where they came from: those held here must not vanish
    else if (stay.length || back.length) out.push({ ...t, mates: [...stay, ...back] });
  }
  // back on their own panel on foot, for the moment
  for (const id of held) {
    const m = mates.get(id)!;
    if (seats.panel.get(id) === id && !out.some((t) => t.id === id)) out.push({ id, state: m.person.state, mates: [m], ship: null });
  }
  return { tiles: out, seats, next };
}

/** `keepPlaces`, and one person alone keeps their place when they get in or out of a ship. */
export function places(order: string[], was: Tile[], tiles: Tile[]): string[] {
  const here = new Set(tiles.map((t) => t.id));
  const solo = new Map(tiles.filter((t) => t.mates.length === 1 && !order.includes(t.id)).map((t) => [t.mates[0].row.id, t.id]));
  const before = new Map(was.map((t) => [t.id, t]));
  const renamed = order.map((id) => {
    const t = before.get(id);
    return !here.has(id) && t?.mates.length === 1 ? (solo.get(t.mates[0].row.id) ?? id) : id;
  });
  return keepPlaces(renamed, tiles.map((t) => ({ id: t.id, name: t.mates[0].row.name, first: !!t.ship })));
}

// ---- Large, Small, Table ----

export type Size = 'large' | 'small' | 'table';
/** What was chosen before; the cards of 0.4.4 are Large. */
export const storedSize = (value: string | null): Size | null => (value === 'table' || value === 'small' || value === 'large' ? value : value === 'cards' ? 'large' : null);
/** Without a choice: many panels stand small, and become large again only when clearly fewer. */
export const autoSize = (panels: number, was: 'large' | 'small' | null): 'large' | 'small' => (panels > 12 ? 'small' : panels <= 8 ? 'large' : (was ?? 'large'));

// ---- drawing at most once a second ----

const shared = (m: Mate, place: string | undefined) => [m.row.ship, m.row.health, m.row.oxygen, m.row.hunger, m.row.thirst, m.person.bpm, m.extra?.gear, m.extra?.contract, m.extra?.lastShip, place].map((v) => v !== null && v !== undefined && v !== '');

/** Somebody, or something somebody shared, is gone: that may not wait for the next draw. */
export function takenAway(was: Array<{ mate: Mate; place?: string }>, now: Array<{ mate: Mate; place?: string }>): boolean {
  const next = new Map(now.map((p) => [p.mate.row.id, p]));
  return was.some((p) => {
    const q = next.get(p.mate.row.id);
    if (!q) return true;
    const has = shared(q.mate, q.place);
    return shared(p.mate, p.place).some((v, i) => v && !has[i]);
  });
}
