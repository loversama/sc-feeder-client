/**
 * The people on the body cam wall: a party or an org. Pure.
 *
 * It shows what a person already shares with that party or org and nothing else: a value that is missing has no
 * place on the panel, no dash and no text.
 */
import { buildRow, enumShort, lvlHeart, lvlHull, lvlNeed, lvlVital, shipNames, titleCase, type Level, type Obj, type Row } from '../../../../shared/telemetry/live-model';

export type State = 'ok' | 'hurt' | 'down' | 'dead' | 'lost';
export type GaugeKey = 'health' | 'oxygen' | 'water' | 'food' | 'hull' | 'shields';
export type Gauge = { key: GaugeKey; label: string; pct: number; level: Level };
export type Person = {
  id: string;
  name: string;
  state: State;
  /** Beats a minute; null = no reading. */
  bpm: number | null;
  heart: Level;
  gauges: Gauge[];
  ship: { name: string; className: string; seat: string } | null;
};

const LABEL: Record<GaugeKey, string> = { health: 'Health', oxygen: 'Oxygen', water: 'Water', food: 'Food', hull: 'Hull', shields: 'Shields' };
const LEVEL: Record<GaugeKey, (p: number | null) => Level> = { health: lvlVital, oxygen: lvlVital, water: lvlNeed, food: lvlNeed, hull: lvlHull, shields: lvlVital };

type Values = Partial<Record<GaugeKey, number | null>>;
/** The rings, in their fixed order. In a ship hull and shields lead, and water and food stay out. */
function gaugesOf(v: Values, inShip: boolean): Gauge[] {
  const keys: GaugeKey[] = inShip ? ['hull', 'shields', 'health', 'oxygen'] : ['health', 'oxygen', 'water', 'food'];
  return keys.flatMap((key) => {
    const pct = v[key];
    return typeof pct === 'number' ? [{ key, label: LABEL[key], pct, level: LEVEL[key](pct) }] : [];
  });
}

/** Hurt: health under 50 or oxygen under 25. */
const isHurt = (v: Values) => (typeof v.health === 'number' && v.health < 50) || (typeof v.oxygen === 'number' && v.oxygen < 25);

function person(p: { id: string; name: string; down: boolean; dead: boolean; lost: boolean; bpm: number; values: Values; ship: Person['ship'] }): Person {
  const state: State = p.lost ? 'lost' : p.dead ? 'dead' : p.down ? 'down' : isHurt(p.values) ? 'hurt' : 'ok';
  // The game keeps sending about 60 after death, and a rate from a connection that stopped is not a reading.
  const bpm = state === 'dead' || state === 'lost' || !(p.bpm > 0) ? null : Math.round(p.bpm);
  const ship = state === 'dead' ? null : p.ship;
  return { id: p.id, name: p.name, state, bpm, heart: bpm === null ? 'na' : lvlHeart(bpm), gauges: state === 'dead' ? [] : gaugesOf(p.values, !!ship), ship };
}

/** A member of an org, from its live board. */
export const fromRow = (r: Row, lost: boolean): Person =>
  person({
    id: r.id,
    name: r.name,
    down: r.condition === 'downed',
    dead: r.condition === 'dead',
    lost,
    bpm: r.heartRate,
    values: { health: r.health, oxygen: r.oxygen, water: r.thirst, food: r.hunger, hull: r.ship?.hull, shields: r.ship?.shields },
    ship: r.ship ? { name: r.ship.name, className: r.ship.className, seat: r.role || r.seat } : null,
  });

/** What the server sends about a party (`overlay_roster`). Member ids are made for that party, never account ids. */
export type RosterMember = { userId: string; name: string; status: string; health: number | null; o2: number | null; shipKey: string | null; crewRole?: string; heartRate?: number; water?: number; food?: number };
export type Roster = { id: string; members: RosterMember[]; ships: Array<{ key: string; className: string; name: string; hull: number | null; shields: number | null }> };

/**
 * A party's people. Somebody who is not in the game and somebody who shares nothing look the same from here
 * (`offline`), and neither has a panel.
 */
export function fromRoster(r: Roster, lost: boolean): Person[] {
  const ships = new Map(r.ships.map((s) => [s.key, s]));
  return r.members
    .filter((m) => m.status !== 'offline')
    .map((m) => {
      const s = m.shipKey ? ships.get(m.shipKey) : undefined;
      const role = titleCase(enumShort(`ACTOR_CREW_ROLE_${m.crewRole ?? ''}`));
      return person({
        id: m.userId,
        name: m.name,
        down: m.status === 'downed',
        dead: m.status === 'dead',
        lost,
        bpm: m.heartRate ?? 0,
        values: { health: m.health, oxygen: m.o2, water: m.water, food: m.food, hull: s?.hull, shields: s?.shields },
        ship: s ? { name: shipNames(s.className, s.name).model, className: s.className, seat: role } : null,
      });
    });
}

/** The same member in the shape of an org's live data, so both kinds of wall draw the same panels. What is missing stays missing. */
export function rowFromRoster(r: Roster, m: RosterMember, now: number): Row {
  const s = m.shipKey ? r.ships.find((x) => x.key === m.shipKey) : undefined;
  const of100 = (v: number | null | undefined): Obj | undefined => (typeof v === 'number' ? { current: v, max: 100 } : undefined);
  const actor: Obj = {
    vitals: { health: of100(m.health), oxygen: of100(m.o2), thirst: of100(m.water), hunger: of100(m.food), heart_rate: m.heartRate },
    state: { locomotion: m.status === 'foot' ? 'ACTOR_LOCOMOTION_STATE_ON_FOOT' : '', ...(m.crewRole ? { crew_role: `ACTOR_CREW_ROLE_${m.crewRole}` } : {}) },
  };
  const vessel = s && { class_name: s.className, name: s.name, ...(s.hull !== null ? { health: s.hull / 100 } : {}), ...(s.shields !== null ? { shields: { level: s.shields / 100 } } : {}) };
  const iso = new Date(now).toISOString();
  const row = buildRow({ userId: m.userId, username: m.name, clientId: '', snapshot: { actor, ...(vessel ? { vehicle: { state: vessel } } : {}) }, capturedAt: iso, receivedAt: iso }, { now, events: [] });
  return { ...row, condition: m.status === 'dead' ? 'dead' : m.status === 'downed' ? 'downed' : 'ok', ship: row.ship && s ? { ...row.ship, hull: s.hull } : null };
}

/** Everybody keeps their place: known people stay where they are, new ones join at the end (`first` ones before the others, by name). */
export function keepPlaces(order: string[], people: Array<{ id: string; name?: string; first?: boolean }>): string[] {
  const now = new Set(people.map((p) => p.id));
  const kept = order.filter((id) => now.has(id));
  const had = new Set(kept);
  return [...kept, ...people.filter((p) => !had.has(p.id)).sort((a, b) => Number(!!b.first) - Number(!!a.first) || (a.name ?? '').localeCompare(b.name ?? '')).map((p) => p.id)];
}

/** Panels in each row, for up to 12 people. Above that the rest stand in a low row. */
const ROWS = [[], [1], [2], [3], [2, 2], [2, 3], [3, 3], [3, 4], [4, 4], [3, 3, 3], [3, 4, 3], [4, 4, 3], [4, 4, 4]];
export const TOP = 12;
const WEIGHT: Record<State, number> = { ok: 1, lost: 1, hurt: 1.22, down: 1.42, dead: 1.42 };
const TROUBLE: Record<State, number> = { ok: 0, lost: 0, hurt: 1, down: 2, dead: 2 };

/** Which rows stand their panels upright (cam above, figure and vitals below). A whole row does the same. */
export function uprightRows(rows: Wall<Cell>['rows'], width: number, height: number): boolean[] {
  const gap = 8;
  const all = rows.reduce((s, r) => s + r.weight, 0);
  const h = height - gap * (rows.length - 1);
  return rows.map((r) => {
    const w = (width - gap * (r.cells.length - 1)) / r.cells.reduce((s, c) => s + c.weight, 0);
    return w * Math.min(...r.cells.map((c) => c.weight)) < 1.05 * ((h * r.weight) / all);
  });
}

/** A panel's place: a person, or a ship with its crew, which takes more room for more cams. */
export type Cell = { id: string; state: State; wide?: number };
export type Wall<T extends Cell> = { rows: Array<{ weight: number; cells: Array<{ item: T; weight: number }> }>; low: T[] };
/** The wall. Trouble grows where it stands; from the low row it takes the place of the last person who is fine. */
export function wall<T extends Cell>(people: T[]): Wall<T> {
  const top = people.slice(0, TOP);
  const low = people.slice(TOP);
  for (const p of [...low].sort((a, b) => TROUBLE[b.state] - TROUBLE[a.state])) {
    if (!TROUBLE[p.state]) break;
    let calm = top.length - 1;
    while (calm >= 0 && TROUBLE[top[calm].state]) calm--;
    if (calm < 0) break;
    const at = low.indexOf(p);
    low[at] = top[calm];
    top[calm] = p;
  }
  let i = 0;
  const rows = ROWS[top.length].map((n) => {
    const cells = top.slice(i, (i += n)).map((item) => ({ item, weight: WEIGHT[item.state] * (item.wide ?? 1) }));
    return { weight: Math.max(...cells.map((c) => WEIGHT[c.item.state])), cells };
  });
  return { rows, low };
}

const isLow = (g: Gauge) => g.level === 'warn' || g.level === 'bad';
export const RING_MIN = 18;
/**
 * The rings for `width`, the same rule on every panel: all of them, smaller when there is less room. When even the
 * smallest don't fit, only those that need attention, with their number.
 */
export function fitGauges(gauges: Gauge[], width: number, ring: number, gap: number): { list: Gauge[]; ring: number; gap: number } {
  const size = (list: Gauge[], g: number) => Math.floor((width - Math.max(0, list.length - 1) * g) / Math.max(1, list.reduce((n, x) => n + (isLow(x) ? 2.05 : 1), 0)));
  for (const list of [gauges, gauges.filter(isLow)]) {
    for (const g of [gap, Math.min(gap, 4)]) if (size(list, g) >= RING_MIN) return { list, ring: Math.min(ring, size(list, g)), gap: g };
  }
  return { list: gauges.filter(isLow), ring: RING_MIN, gap: Math.min(gap, 4) };
}

/** A player whose connection is lost is said by how old what is shown is; NO SIGNAL is only ever the camera. */
export const lastSeen = (age: string) => (age && age !== 'now' ? `Last seen ${age}` : 'Last seen');
export const WORD: Record<State, string> = { ok: '', hurt: '', down: 'Down', dead: 'Dead', lost: 'No signal' };
/** What a screen reader hears for a panel. */
export const spoken = (p: Person) =>
  [p.name, WORD[p.state] || (p.state === 'hurt' ? 'Hurt' : ''), p.ship ? p.ship.name : '', p.bpm ? `heart rate ${p.bpm}` : '', ...p.gauges.filter(isLow).map((g) => `${g.label.toLowerCase()} ${g.pct}%`)].filter(Boolean).join(', ');
