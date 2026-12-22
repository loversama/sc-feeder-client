/**
 * Seats: readable names from the game's own seat ids, and where each seat of a ship is on its top view.
 * The positions (ship-seats.json) come from the game's ship files; a ship whose shape did not fit its picture well is
 * left out. A seat we cannot place for sure has no circle: it is counted by its type instead.
 */
import SEATS from './ship-seats.json';

/** `AEGS_Idris_Seat_Engineer_700000000009` -> `AEGS_Idris_Seat_Engineer`. */
export const seatId = (raw: unknown) => (typeof raw === 'string' ? raw.replace(/_\d{5,}$/, '') : '');

/** Words in an id that belong to the ship or to the build of the seat, not to the place. */
const NOISE = /command_module|cyclone_module/gi;
/** First match wins. `n` = how a place reads with it: before the noun ("Upper turret") or after ("Co-pilot left"). */
const KINDS: [RegExp, string, 'before'?][] = [
  [/prison/, 'Prisoner'], [/\bbrig\b/, 'Brig'],
  [/esc(ape)? pod/, 'Escape pod'],
  [/\bbed\b/, 'Bed'],
  [/\bdrop\b/, 'Drop seat'],
  [/passenger/, 'Passenger'],
  [/drone.* pilot/, 'Drone pilot'], [/drone/, 'Drones'],
  [/remote ?turret|turret console|console turret/, 'Remote turret', 'before'],
  [/tractor/, 'Tractor beam'],
  [/turret mining/, 'Mining turret', 'before'], [/turret radar/, 'Radar turret', 'before'],
  [/turret/, 'Turret', 'before'], [/gunner/, 'Gunner', 'before'],
  [/co ?pilot/, 'Co-pilot'], [/co ?driver/, 'Co-driver'],
  [/battle bridge/, 'Battle bridge'],
  [/captain/, 'Captain'], [/pilot/, 'Pilot'], [/driver/, 'Driver'],
  [/engineer/, 'Engineer'], [/torpedo/, 'Torpedoes'], [/bomb/, 'Bombs'],
  [/radar console|scanning/, 'Scanning'], [/cargo/, 'Cargo'], [/cart/, 'Cargo carts'],
  [/\bsup(port)?\b/, 'Support'], [/security/, 'Security'], [/tactical/, 'Tactical'], [/comms/, 'Comms'], [/science/, 'Science'],
  [/\batc\b/, 'Air traffic control'], [/operations/, 'Operations'],
  [/bridge/, 'Bridge'], [/module/, 'Module'], [/station/, 'Station'],
];
/** Always in this order, whatever the id does. */
const PLACES: [RegExp, string][] = [
  [/\b(upper|top)\b/, 'upper'], [/\b(lower|bottom)\b/, 'lower'], [/\b(front|nose)\b/, 'front'], [/\b(rear|back)\b/, 'rear'],
  [/\bmiddle\b/, 'middle'], [/\bleft\b/, 'left'], [/\bright\b/, 'right'],
];
/** Names the rules above would get wrong or leave the same for two places. */
const EXACT: Record<string, string> = {
  AEGS_Idris_SCItem_Seat_Bridge_Rear_Left_Back: 'Bridge rear left, second row',
  AEGS_Idris_SCItem_Seat_Bridge_Rear_Right_Back: 'Bridge rear right, second row',
  RSI_Constellation_SCItem_Seat_Merlin: 'Merlin', RSI_Constellation_SCItem_Seat_Archimedes: 'Archimedes',
  CRUS_Starlifter_SCItem_Turret_Seat_Bridge: 'Bridge turret',
};
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export type SeatText = { name: string; kind: string };
export function seatText(raw: unknown): SeatText {
  const id = seatId(raw);
  if (!id) return { name: '', kind: '' };
  const w = id.replace(NOISE, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_+/g, ' ').toLowerCase();
  const k = KINDS.find(([re]) => re.test(w));
  const kind = k?.[1] ?? 'Seat';
  if (EXACT[id]) return { name: EXACT[id], kind };
  const drop = /drop ([a-z]) 0*(\d+)$/.exec(w);
  if (drop) return { name: `${kind} ${drop[1].toUpperCase()}${drop[2]}`, kind };
  const at = PLACES.filter(([re]) => re.test(w)).map(([, p]) => p);
  // "Side turret" only where nothing says which side
  if (k?.[2] && !at.length && /\bside\b/.test(w)) at.push('side');
  if (!at.length) return { name: kind, kind };
  return { name: k?.[2] ? upper(`${at.join(' ')} ${kind.toLowerCase()}`) : `${kind} ${at.join(' ')}`, kind };
}
/** For a line of text: '' when the id says no more than that it is a seat. */
export const seatName = (raw: unknown) => seatText(raw).name.replace(/^Seat$/, '');

// --- on the ship -------------------------------------------------------------------
/** x and y on the ship dial (200 units, nose up). */
export type Seat = SeatText & { id: string; x: number; y: number };
/** `id` is null for a seat we know of but cannot place. */
type Entry = [id: string, x: number, y: number] | [id: string];
const DATA = SEATS as unknown as { ships: Record<string, Entry[]>; same: Record<string, string> };
const LIST = new Map([...Object.entries(DATA.ships), ...Object.entries(DATA.same).map(([c, as]) => [c, DATA.ships[as]] as const)].map(([c, l]) => [c.toLowerCase(), l]));
/** The same ship as its picture (topViewUrl): an edition without a list of its own is its base model. */
function entries(className: string): Entry[] | undefined {
  const parts = className.toLowerCase().split('_');
  for (let n = parts.length; n >= 2; n--) {
    const c = parts.slice(0, n).join('_');
    const hit = LIST.get(c) ?? LIST.get(`${c}_gs`);
    if (hit) return hit;
  }
}
/** Two circles closer than this touch. */
const APART = 7.6;
/** A circle is never drawn further than this (its own radius) from the seat's real place. */
const NUDGE = 4;
/** Seats this close are above one another (two decks): a top view cannot tell them apart. */
const STACKED = 2;
/** From this many seats touching one another it is a bridge, not a cockpit: list them all. */
const BRIDGE = 6;
const cache = new Map<string, { placed: Seat[]; listed: { kind: string; ids: string[]; of: number }[] } | null>();

/** Every seat of a ship: those with a place on the picture, and the rest counted by type. null = a ship we do not know. */
export function shipSeats(className: string | null | undefined) {
  const c = seatId(className);
  if (cache.has(c)) return cache.get(c)!;
  const list = entries(c);
  let out = null;
  if (list) {
    const count = new Map<string, number>();
    for (const [id] of list) count.set(id, (count.get(id) ?? 0) + 1);
    // The same id twice aboard (left and right wing turret): the game does not say which one somebody is in.
    const sure = (e: Entry) => e.length === 3 && count.get(e[0]) === 1;
    const placed = apart(list.filter(sure).map((e) => ({ id: e[0], x: e[1]!, y: e[2]!, ...seatText(e[0]) })));
    // The one seat of a ship is the pilot's, also when its id only says "seat".
    if (list.length === 1 && placed[0]?.kind === 'Seat') placed[0].name = placed[0].kind = 'Pilot';
    const shown = new Set(placed.map((p) => p.id));
    const listed = new Map<string, { kind: string; ids: string[]; of: number }>();
    for (const e of list) {
      if (shown.has(e[0])) continue;
      const { kind } = seatText(e[0]);
      const l = listed.get(kind) ?? { kind, ids: [], of: 0 };
      l.of++;
      if (!l.ids.includes(e[0])) l.ids.push(e[0]);
      listed.set(kind, l);
    }
    out = { placed, listed: [...listed.values()] };
  }
  cache.set(c, out);
  return out;
}
/**
 * The circles that can be drawn without touching. Seats a small nudge cannot part, and the whole of a big ship's
 * bridge, get no circle: they are listed beside the ship.
 */
function apart(seats: Seat[]): Seat[] {
  const gap = (a: Seat, b: Seat) => Math.hypot(a.x - b.x, a.y - b.y);
  const touch = (a: Seat, b: Seat) => gap(a, b) < APART - 0.01;
  const crowd = (from: Seat) => {
    const c = new Set([from]);
    for (const s of c) for (const o of seats) if (touch(s, o)) c.add(o);
    return c.size;
  };
  let left = seats.filter((s) => crowd(s) < BRIDGE && !seats.some((o) => o !== s && gap(o, s) < STACKED));
  for (;;) {
    const p = left.map((s) => ({ ...s }));
    spread(p);
    const bad = left.filter((s, i) => gap(p[i], s) > NUDGE || p.some((o, j) => j !== i && touch(o, p[i])));
    if (!bad.length) return p;
    left = left.filter((s) => !bad.includes(s));
  }
}
function spread(p: Seat[]) {
  for (let round = 0; round < 80; round++) {
    let moved = false;
    for (let i = 0; i < p.length; i++)
      for (let j = i + 1; j < p.length; j++) {
        let dx = p[j].x - p[i].x;
        let dy = p[j].y - p[i].y;
        const d = Math.hypot(dx, dy);
        if (d >= APART - 0.01) continue;
        if (d < 0.5) [dx, dy] = [0, 1];
        const f = (APART - d) / 2 / Math.max(d, 1);
        p[i].x -= dx * f; p[i].y -= dy * f; p[j].x += dx * f; p[j].y += dy * f;
        moved = true;
      }
    if (!moved) return;
  }
}

/** The circle somebody sits in, or null when their seat has no sure place on this ship. */
export const seatMark = (className: string | null | undefined, rawSeat: unknown): Seat | null => shipSeats(className)?.placed.find((s) => s.id === seatId(rawSeat)) ?? null;

export type SeatCount = { kind: string; taken: number; of: number };
/** The seats without a circle, by type, with how many are taken. */
export function seatCounts(className: string | null | undefined, rawSeats: unknown[]): SeatCount[] {
  const ids = rawSeats.map(seatId);
  return (shipSeats(className)?.listed ?? []).map((l) => ({ kind: l.kind, of: l.of, taken: Math.min(l.of, ids.filter((i) => l.ids.includes(i)).length) }));
}
