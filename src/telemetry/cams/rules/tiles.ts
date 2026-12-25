/**
 * What stands on the wall: one panel per person on foot, one per ship with everybody aboard. Pure.
 */
import { groupByShip, type ShipKeys } from './board-ships';
import { buildRow, type Row, type Ship } from '../../../../shared/telemetry/live-model';
import type { Person, State } from './room';

/** What a board says besides the readings: the ship somebody on foot got out of (`live`: somebody aboard still reports), and the gear they share. */
export type Extra = { lastShip?: unknown; live?: boolean; gear?: unknown; contract?: { name: string; organization?: string; objective?: string } };
/** `basic`: only what the party's list says, no readings of their own. */
export type Mate = { row: Row; person: Person; extra?: Extra; basic?: boolean };
export type Tile = {
  id: string;
  /** The worst state of anybody in it. */
  state: State;
  /** The pilot first. */
  mates: Mate[];
  ship: Ship | null;
};

/** Somebody of whom only a cam is known. */
export function strangerMate(id: string, name: string): Mate {
  const iso = new Date(0).toISOString();
  const row = buildRow({ userId: id, username: name, clientId: '', snapshot: {}, capturedAt: iso, receivedAt: iso }, { now: 0, events: [] });
  return { row, person: { id, name, state: 'ok', bpm: null, heart: 'na', gauges: [], ship: null } };
}

const WORST: State[] = ['dead', 'down', 'hurt', 'ok', 'lost'];
const pilotFirst = (m: Mate) => (/^pilot$/i.test(m.row.role) ? 0 : m.row.ship?.flight ? 1 : 2);

/** The ship as the crew member knows it who has the most to say about it. */
const shipOf = (mates: Mate[]): Ship => (mates.find((m) => m.row.ship!.flight && m.person.state !== 'lost') ?? mates.find((m) => m.person.state !== 'lost') ?? mates[0]).row.ship!;

export function tilesOf(mates: Mate[], keys: ShipKeys): Tile[] {
  const by = new Map(mates.map((m) => [m.row.id, m]));
  // Somebody dead has left the ship for the wall.
  const aboard = mates.filter((m) => m.row.ship && m.person.state !== 'dead');
  const ships = groupByShip(aboard.map((m) => m.row), keys).map(({ key, members }): Tile => {
    const crew = members.map((r) => by.get(r.id)!).sort((a, b) => pilotFirst(a) - pilotFirst(b) || a.row.name.localeCompare(b.row.name));
    return { id: `ship:${key}`, state: WORST.find((s) => crew.some((m) => m.person.state === s))!, mates: crew, ship: shipOf(crew) };
  });
  return [...ships, ...mates.filter((m) => !aboard.includes(m)).map((m): Tile => ({ id: m.row.id, state: m.person.state, mates: [m], ship: null }))];
}

/** The same panel as before when nothing on it changed, so it is not drawn again. */
export function sameTiles(was: Tile[], now: Tile[]): Tile[] {
  const old = new Map(was.map((t) => [t.id, t]));
  const next = now.map((t) => {
    const o = old.get(t.id);
    return o && o.state === t.state && o.ship === t.ship && o.mates.length === t.mates.length && o.mates.every((m, i) => m.row === t.mates[i].row && m.person === t.mates[i].person) ? o : t;
  });
  return next.length === was.length && next.every((t, i) => t === was[i]) ? was : next;
}

/**
 * Yourself stands in this PC's own gear, whatever you share; everybody else only in what their board sends. With
 * nothing known on this PC, what the board sends stays.
 */
export function withOwnGear(tiles: Tile[], selfId: string | null, gear: unknown): Tile[] {
  if (!selfId || !gear) return tiles;
  return tiles.map((t) => (t.mates.some((m) => m.row.id === selfId) ? { ...t, mates: t.mates.map((m) => (m.row.id === selfId ? { ...m, extra: { ...m.extra, gear } } : m)) } : t));
}
