/** What the Org and Party overview shows, and in which order. No Vue in here. */
import { WORD } from '../cams/rules/room';
import { jumpSpeed, type Doing, type Trip } from '../cams/rules/ship-trip';
import type { Mate, Tile } from '../cams/rules/tiles';
import { kitFromGear } from '../../../shared/telemetry/live-gear';
import { vitalList } from '../../../shared/telemetry/vitals';
import { lvlHull, lvlVital } from '../../../shared/telemetry/live-model';

export type Tone = 'acc' | 'warn' | 'bad' | 'neutral';
/** One card: a ship with its crew, or a person on foot. */
export type Item = { id: string; tile: Tile; title: string; tag: string; tone: Tone; /** 2 = bad, 1 = something is wrong. */ trouble: number; /** The tag without a person's name, for a narrow card. */ short: string; /** People in it who need help. */ help: number; ship: boolean };
export type Filter = 'all' | 'ships' | 'foot' | 'help';

/** One thing wrong, in the words of a card's header. 2 = bad. */
export type Trouble = { level: 1 | 2; word: string };
const LEVEL = { bad: 2, warn: 1 } as const;

/** What is wrong with one person. */
function ownTroubles(m: Mate): Trouble[] {
  if (m.person.state === 'lost') return [];
  if (m.person.state === 'dead') return [{ level: 2, word: 'Dead' }];
  if (m.person.state === 'down' || m.row.health === 0) return [{ level: 2, word: 'Down' }];
  const out: Trouble[] = [];
  const h = m.row.health === null ? 'ok' : lvlVital(m.row.health);
  const o = m.row.oxygen === null || m.row.oxygen === undefined ? 'ok' : lvlVital(m.row.oxygen);
  if (h === 'bad' || h === 'warn') out.push({ level: LEVEL[h], word: `Health ${m.row.health}%` });
  if (o === 'bad' || o === 'warn') out.push({ level: LEVEL[o], word: `O2 ${m.row.oxygen}%` });
  if (!out.length && m.person.state === 'hurt') out.push({ level: 1, word: 'Hurt' });
  return out;
}

export function itemOf(tile: Tile, doing?: Doing): Item {
  const ship = tile.ship;
  const lost = tile.state === 'lost';
  const people = tile.mates.map((m) => ({ m, own: ownTroubles(m) }));
  const worn = ship && !lost && typeof ship.hull === 'number' ? lvlHull(ship.hull) : '';
  const hull = worn === 'bad' || worn === 'warn' ? [{ level: LEVEL[worn], word: `Hull ${ship!.hull}%` }] : [];
  const ofShip: Trouble[] = [...hull, ...(lost ? [] : (doing?.problems ?? []).filter((x) => !(hull.length && x.title.startsWith('Hull'))).map((x) => ({ level: (x.level === 'bad' ? 2 : 1) as 1 | 2, word: x.title })))];
  // in a ship the header says whose trouble it is
  const all = [...people.flatMap(({ m, own }) => own.map((t) => (ship ? { ...t, word: `${m.row.name} ${t.word}` } : t))), ...ofShip].sort((a, b) => b.level - a.level);
  const hurt = people.filter((x) => x.own.length).length;
  // where the header has no room for the name, a person's trouble is counted instead
  const person = ship && all.length ? people.find((p) => p.own.some((t) => all[0].word === `${p.m.row.name} ${t.word}`)) : undefined;
  // a reading stands alone ("Health 46%"), a state is counted ("1 Down")
  const bare = person ? all[0].word.slice(person.m.row.name.length + 1) : '';
  const short = !person ? all[0]?.word : /^(Health|O2) /.test(bare) ? bare : `1 ${bare}`;
  const state = !ship ? WORD[tile.state] : lost ? WORD.lost : '';
  const first = tile.mates[0].row;
  const trouble = lost || !all.length ? 0 : all[0].level;
  return {
    id: tile.id,
    tile,
    title: ship?.name ?? first.name,
    tag: all.length ? `${all[0].word}${all.length > 1 ? ` +${all.length - 1}` : ''}` : state || (ship ? (doing?.now === 'jump' ? 'Quantum jump' : ship.landed ? 'Landed' : `${tile.mates.length} aboard`) : first.status === 'Unknown' ? '' : first.status),
    short: all.length ? `${short}${all.length > 1 ? ` +${all.length - 1}` : ''}` : '',
    tone: lost ? 'neutral' : trouble === 2 ? 'bad' : trouble ? 'warn' : 'acc',
    trouble,
    help: hurt || (ofShip.length ? tile.mates.length : 0),
    ship: !!ship,
  };
}

/** People behind each filter. */
export function counts(items: Item[]): Record<Filter, number> {
  const people = (list: Item[]) => list.reduce((n, i) => n + i.tile.mates.length, 0);
  return { all: people(items), ships: people(items.filter((i) => i.ship)), foot: people(items.filter((i) => !i.ship)), help: items.reduce((n, i) => n + i.help, 0) };
}

export function shown(items: Item[], filter: Filter, search: string): Item[] {
  const q = search.trim().toLowerCase();
  return items.filter(
    (i) => (filter === 'all' || (filter === 'ships' ? i.ship : filter === 'foot' ? !i.ship : !!i.trouble)) && (!q || i.title.toLowerCase().includes(q) || i.tile.mates.some((m) => m.row.name.toLowerCase().includes(q))),
  );
}

/** In trouble first, then ships, then people on foot, whoever has no signal last; inside those, everybody stays where `places` had them. */
export function ordered(items: Item[], places: string[]): Item[] {
  const at = new Map(places.map((id, i) => [id, i]));
  return [...items].sort((a, b) => Number(a.tile.state === 'lost') - Number(b.tile.state === 'lost') || b.trouble - a.trouble || Number(b.ship) - Number(a.ship) || (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9));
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

const KIND = /\s+((?:(?:Energy|Laser|Twin|Sniper|Assault|Rocket|Missile|Frag) )*(?:Rifle|SMG|Pistol|LMG|Shotgun|Railgun|Launcher))$/;
/** A gun's name and the kind of weapon at its end: a long one leaves the kind out before it cuts the name. */
export function gunName(full: string): { name: string; kind: string } {
  const m = KIND.exec(full);
  return m ? { name: full.slice(0, m.index), kind: m[1] } : { name: full, kind: '' };
}

/** How many readings a person's card has: heart and vitals that are shared; without a signal their rows stay. */
export const readingsOf = (m: Mate) => vitalList(m.row).filter((v) => v.pct !== null).length + (m.person.bpm || m.person.state === 'lost' ? 1 : 0);

/** The hand-held guns somebody carries, the one in the hand first. Empty places are left out. */
export function gunsOf(gear: unknown): Array<{ cls: string; inHand: boolean }> {
  const kit = kitFromGear(gear, () => '');
  if (!kit) return [];
  const inHand = kit.handFrom && GUN_SLOTS.includes(kit.handFrom as (typeof GUN_SLOTS)[number]) ? kit.slots.hand : null;
  const rest = GUN_SLOTS.flatMap((slot) => (kit.slots[slot]?.cls ? [{ cls: kit.slots[slot]!.cls, inHand: false }] : []));
  return inHand?.cls ? [{ cls: inHand.cls, inHand: true }, ...rest] : rest;
}
const GUN_SLOTS = ['primary1', 'primary2', 'sidearm'] as const;

/**
 * How many cards stand side by side. Of the counts that fit the width and need no more rows than the widest, the one
 * with the fewest empty places; at a tie the wider one. Four or fewer stay two by two.
 */
export function cardColumns(cards: number, width: number): number {
  const fits = width < 640 ? 1 : width < 1200 ? 2 : width < 1700 ? 3 : 4;
  const most = Math.max(1, Math.min(fits, cards, cards < 5 ? 2 : 4));
  const rows = Math.ceil(cards / most);
  let best = most;
  for (let c = most - 1; c > 1; c--) if (Math.ceil(cards / c) === rows && c * rows - cards < best * rows - cards) best = c;
  return best;
}

/** One grid for the cards: what one needs, and what its row then gives every card in it. */
export type Need = { ship: boolean; /** People aboard. */ aboard: number; guns: number; camera: boolean; lastShip: boolean; contract: boolean; /** Lines of readings, two readings to a line. */ reads: number };
export type Row = { height: number; /** List lines, the same for every card of the row. */ lines: number; reads: number; /** The picture over the whole width, the readings under it. */ tall: boolean };
export const LINE = 28;
const MIN_ROW = 340, MAX_ROW = 620, ROW_GAP = 8;
/** Under the header, the readings and the list, at least this much must be left for a picture on top. */
const HEADER = 31, FOOT = 46, PICTURE = 225;

/** Lines a person's readings take under a picture: two to a line, exactly three in one. */
export const readLines = (readings: number) => (readings === 3 ? 1 : Math.ceil(readings / 2));
/** Lines of the list: the crew, or guns (two a line beside a camera) and two for a last ship; one more for a contract. */
export const listLines = (n: Need, most: number) => (n.ship ? Math.min(most, n.aboard) : Math.min(4, n.camera ? Math.ceil(n.guns / 2) : n.guns) + (n.lastShip ? 2 : 0)) + (n.contract ? 1 : 0);

export function cardRows(needs: Need[], columns: number, viewHeight: number, viewWidth = 0): Row[] {
  // a high row ends where a picture over the whole width (16:9, 10 above and below) has its room
  const card = viewWidth ? (viewWidth - ROW_GAP * (columns - 1)) / columns : 0;
  const rows = Array.from({ length: Math.ceil(needs.length / columns) }, (_, i) => needs.slice(i * columns, (i + 1) * columns));
  const lines = (row: Need[], most: number) => Math.max(0, ...row.map((n) => listLines(n, most)));
  const least = rows.map((r) => Math.max(MIN_ROW, 226 + lines(r, 4) * LINE));
  // the rows share the view's height; one that needs more takes it, none grows past the most
  const room = viewHeight - ROW_GAP * (rows.length - 1);
  let low = MIN_ROW, high = MAX_ROW;
  const at = (level: number) => least.map((m) => Math.max(m, level));
  while (high > low) {
    const mid = Math.ceil((low + high) / 2);
    if (at(mid).reduce((a, b) => a + b, 0) <= room) low = mid;
    else high = mid - 1;
  }
  // short by under a pixel a row: the rows at their minimum give that pixel up, rather than showing a scrollbar
  const short = at(low).reduce((a, b) => a + b, 0) - room;
  const spare = short > 0 && short <= least.filter((m) => m === MIN_ROW).length ? 1 : 0;
  return at(low).map((h, i) => {
    const height = h === MIN_ROW ? h - spare : h;
    const reads = Math.max(0, ...rows[i].map((n) => n.reads));
    const fits = (l: number) => height - HEADER - FOOT - (reads * 30 + 4) - l * LINE >= PICTURE;
    // a high row lists everybody aboard, up to eight, if the picture still has its room
    const all = lines(rows[i], 8);
    const some = lines(rows[i], 4);
    const [count, tall] = fits(all) ? [all, true] : [some, fits(some)];
    const needed = HEADER + Math.ceil(((card - 28) * 9) / 16) + 20 + reads * 30 + 4 + count * LINE + 1 + FOOT;
    return { height: tall && card ? Math.min(height, Math.max(MIN_ROW - spare, needed)) : height, lines: count, reads, tall };
  });
}

/** "0.70 c" in a jump; '' outside one and while there is nothing to tell it by. */
export const inC = (t: Trip | null | undefined) => (t?.stage === 'travelling' && jumpSpeed(t) ? `${jumpSpeed(t)} c` : '');
/** A card's Flight cell. In a jump the game reports 0 m/s: the jump's speed, or no cell (null) until it is known. */
export function flightCell(ship: { landed: boolean; readouts: { label: string; value: string; unit?: string }[] }, trip: Trip | null): string | null {
  if (trip?.stage === 'travelling') return inC(trip) || null;
  const speed = ship.readouts.find((r) => r.label === 'Speed');
  return ship.landed ? 'Landed' : speed ? `${speed.value} ${speed.unit}` : '';
}
