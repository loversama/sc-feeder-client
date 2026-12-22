/** What the Org and Party overview shows, and in which order. No Vue in here. */
import { WORD } from '../cams/rules/room';
import type { Doing } from '../cams/rules/ship-trip';
import type { Mate, Tile } from '../cams/rules/tiles';
import { lvlVital } from '../../../shared/telemetry/live-model';

export type Tone = 'acc' | 'warn' | 'bad' | 'neutral';
/** One card: a ship with its crew, or a person on foot. */
export type Item = { id: string; tile: Tile; title: string; tag: string; tone: Tone; /** 2 = down or dead, 1 = something is wrong. */ trouble: number; ship: boolean };
export type Filter = 'all' | 'ships' | 'foot' | 'help';

const low = (m: Mate) => m.person.state !== 'lost' && m.row.health !== null && lvlVital(m.row.health) !== 'ok';

export function itemOf(tile: Tile, doing?: Doing): Item {
  const ship = tile.ship;
  const lost = tile.state === 'lost';
  const problem = lost ? undefined : doing?.problems[0];
  const out = tile.state === 'down' || tile.state === 'dead';
  const hurt = tile.mates.some(low);
  const trouble = out || problem?.level === 'bad' ? 2 : problem || hurt || tile.state === 'hurt' ? 1 : 0;
  const state = !ship ? WORD[tile.state] : lost ? WORD.lost : '';
  const first = tile.mates[0].row;
  return {
    id: tile.id,
    tile,
    title: ship?.name ?? first.name,
    tag: state || problem?.title || (hurt ? 'Health low' : '') || (ship ? (doing?.now === 'jump' ? 'Quantum jump' : ship.landed ? 'Landed' : `${tile.mates.length} aboard`) : first.status === 'Unknown' ? '' : first.status),
    tone: lost ? 'neutral' : trouble === 2 ? 'bad' : trouble ? 'warn' : 'acc',
    trouble: lost ? 0 : trouble,
    ship: !!ship,
  };
}

/** People behind each filter. */
export function counts(items: Item[]): Record<Filter, number> {
  const people = (list: Item[]) => list.reduce((n, i) => n + i.tile.mates.length, 0);
  return { all: people(items), ships: people(items.filter((i) => i.ship)), foot: people(items.filter((i) => !i.ship)), help: people(items.filter((i) => i.trouble)) };
}

export function shown(items: Item[], filter: Filter, search: string): Item[] {
  const q = search.trim().toLowerCase();
  return items.filter(
    (i) => (filter === 'all' || (filter === 'ships' ? i.ship : filter === 'foot' ? !i.ship : !!i.trouble)) && (!q || i.title.toLowerCase().includes(q) || i.tile.mates.some((m) => m.row.name.toLowerCase().includes(q))),
  );
}

/** In trouble first, then ships, then people on foot; inside those, everybody stays where `places` had them. */
export function ordered(items: Item[], places: string[]): Item[] {
  const at = new Map(places.map((id, i) => [id, i]));
  return [...items].sort((a, b) => b.trouble - a.trouble || Number(b.ship) - Number(a.ship) || (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
}

export type SortKey = 'name' | 'heart' | 'health';
/** The table sorted by a column: a ship counts with its crew's most telling reading. */
export function sorted(items: Item[], key: SortKey, down: boolean): Item[] {
  const num = (i: Item) => {
    const all = i.tile.mates.flatMap((m) => (key === 'heart' ? (m.person.bpm ?? []) : (m.row.health ?? [])));
    return all.length ? (key === 'heart' ? Math.max(...all) : Math.min(...all)) : null;
  };
  return [...items].sort((a, b) => {
    if (key === 'name') return a.title.localeCompare(b.title) * (down ? -1 : 1);
    const [x, y] = [num(a), num(b)];
    // Without a reading: at the end, whichever way it is sorted.
    return x === null || y === null ? Number(x === null) - Number(y === null) : (x - y) * (down ? -1 : 1);
  });
}
