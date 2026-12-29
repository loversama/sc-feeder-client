/**
 * Live game-telemetry view model (SC 5.0+ snapshots). Port of the website's utils/telemetry/liveModel.ts:
 * the same mapping, plus raw flight numbers for the gauges and colours as theme tokens (--tl-*).
 *
 * Pure functions only: a raw server-shape `Live` (snapshot + timestamps) plus the board's event
 * timeline go in, a display-ready `Row` comes out. The live board, the dashboard and the dev
 * fixture preview all use this same mapping, so the preview cannot drift from live data.
 *
 * Wire notes (see the client's docs/TELEMETRY.md):
 *  - proto3 JSON drops zero/false values: a missing number inside a present message means 0;
 *  - enum values are long strings (`VEHICLE_MASTER_MODE_SCM`); some numbers may arrive as strings;
 *  - `altitude` is FLT_MAX (3.4e38) when the game has no reading.
 */
import { withoutMakerCodes } from '../game-names';
import { heldHeading, instrumentHeading } from '../location/heading';
import { MAX_FLYING_SPEED } from '../location/carry';
import { crewRoleText } from './crew-role';
import { seatId, seatName } from './seats';
export { seatName };

export type Obj = Record<string, any>;
export type Live = { userId: string; username?: string; clientId: string; snapshot: Obj; capturedAt: string; receivedAt: string; fps?: number; channel?: string; gear?: unknown };
import type { NameRef } from '../wiki-names';
export type BoardEvent = {
  id: string;
  type: string;
  at: string;
  severity?: string;
  summary: string;
  userId: string;
  username?: string;
  data?: Obj;
  context?: Obj;
  vehicle?: { name?: string; className?: string };
  category?: string;
};
export type Level = 'ok' | 'warn' | 'bad' | 'na';
export type Tone = 'acc' | 'ok' | 'warn' | 'bad' | 'na';

export const STALE_MS = 60_000;
/** A downed/dead state older than this is no longer shown (the player has long since moved on). */
const DOWN_STATE_MS = 15 * 60_000;

// --- helpers -------------------------------------------------------------------
export const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? x : Number(x) || 0);
export const has = (x: unknown) => x !== undefined && x !== null;
const truthy = (x: unknown) => x === true || x === 'true';
export const gaugePct = (g: any): number | null =>
  g && num(g.max) > 0 ? Math.max(0, Math.min(100, Math.round((num(g.current) / num(g.max)) * 100))) : null;
export const ratioPct = (x: unknown) => Math.round(Math.max(0, Math.min(100, num(x) <= 1 ? num(x) * 100 : num(x))));
export const enumShort = (v: unknown) => {
  const s = typeof v === 'string' && v ? v.replace(/^[A-Z]+(?:_[A-Z]+)*?_(STATE|ROLE|MODE|TYPE)_/, '').replace(/_/g, ' ').toLowerCase() : '';
  return s === 'unspecified' || s === 'none' ? '' : s;
};
export const titleCase = (s: string) => s.replace(/\b\w/g, (c) => c.toUpperCase());
export const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
export const pc = (p: number | null) => (p === null ? '—' : `${p}%`);
export const hue = (s: string) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
};
export const agoText = (now: number, iso: string | number) => {
  const s = Math.max(0, Math.round((now - (typeof iso === 'number' ? iso : Date.parse(iso))) / 1000));
  if (s < 2) return 'now';
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  return `${Math.floor(s / 3600)}h`;
};
export const clockTime = (iso: string | number) => new Date(iso).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
export const duration = (ms: number) => {
  const m = Math.max(0, Math.floor(ms / 60_000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : `${m}m`;
};

export const lvlVital = (p: number | null): Level => (p === null ? 'na' : p < 25 ? 'bad' : p < 50 ? 'warn' : 'ok');
export const lvlNeed = (p: number | null): Level => (p === null ? 'na' : p < 15 ? 'bad' : p < 35 ? 'warn' : 'ok');
export const lvlHull = (p: number | null): Level => (p === null ? 'na' : p < 30 ? 'bad' : p < 60 ? 'warn' : 'ok');
export const lvlTank = (p: number | null): Level => (p === null ? 'na' : p < 10 ? 'bad' : p < 25 ? 'warn' : 'ok');
export const lvlHeart = (bpm: number): Level => (!bpm ? 'na' : bpm >= 150 || bpm < 40 ? 'bad' : bpm >= 120 ? 'warn' : 'ok');
export const lvlTemp = (c: number): Level => (!c ? 'na' : c < 33 || c > 40.5 ? 'bad' : c < 35 || c > 39 ? 'warn' : 'ok');

// --- names ---------------------------------------------------------------------
const MAKERS: Record<string, string> = {
  AEGS: 'Aegis Dynamics', ANVL: 'Anvil Aerospace', ARGO: 'Argo Astronautics', BANU: 'Banu', CNOU: 'Consolidated Outland',
  CRUS: 'Crusader Industries', DRAK: 'Drake Interplanetary', ESPR: 'Esperia', GAMA: 'Gatac Manufacture', GRIN: 'Greycat Industrial',
  KRIG: 'Kruger Intergalactic', MISC: 'MISC', MRAI: 'Mirai', ORIG: 'Origin Jumpworks', RSI: 'Roberts Space Industries',
  TMBL: 'Tumbril Land Systems', VNCL: 'Vanduul', XIAN: 'Aopoa', XNAA: 'Aopoa',
};
/** `RSI_Galaxy_877609015558` -> `RSI_Galaxy`. */
export const stripEntityId = (s: string) => s.replace(/_\d{5,}$/, '');
/** `RSI_Galaxy` -> { maker: 'Roberts Space Industries', code: 'RSI', model: 'Galaxy' }. */
export const shipNames = (className: string, rawName: string, manufacturer?: string) => {
  const cls = stripEntityId(className || rawName || '');
  const m = /^([A-Z]{3,5})_(.+)$/.exec(cls);
  const code = m && MAKERS[m[1]] ? m[1] : '';
  const model = (code ? m![2] : cls).replace(/_/g, ' ').trim();
  return { maker: manufacturer || (code ? MAKERS[code] : ''), code, model: model || 'Vehicle' };
};
/**
 * The vehicle a seat belongs to, from the seat's own name: `TMBL_Nova_SCItem_Seat_CoDriver_<id>` -> Tumbril Nova.
 * For ground vehicles, which send no vehicle section at all (5.0.205). null for chairs and unknown makers.
 */
export const seatVehicle = (raw: unknown): { name: string; maker: string; className: string } | null => {
  const s = stripEntityId(typeof raw === 'string' ? raw : '');
  const m = /^([A-Z]{3,5})_(.+?)(?:_SCItem)?_Seat/.exec(s);
  if (!m || !MAKERS[m[1]]) return null;
  const model = m[2].replace(/_(?:Co)?(?:Pilot|Driver|Gunner)$/i, '');
  if (!model) return null;
  const className = `${m[1]}_${model}`;
  const n = shipNames(className, '');
  return { name: n.model, maker: n.maker, className };
};
/** `KLWE_LaserRepeater_S5_877609015626` -> `Laser Repeater S5`. */
export const weaponName = (raw: unknown) => {
  const s = stripEntityId(typeof raw === 'string' ? raw : '');
  const parts = s.split('_').filter(Boolean);
  if (parts.length > 1 && /^[A-Z]{3,5}$/.test(parts[0])) parts.shift();
  return parts.join(' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim() || 'Weapon';
};
/** Event summaries carry raw ids (`Entered RSI_Galaxy_877609015558`); make them readable. */
export const evText = (s: string) =>
  withoutMakerCodes(s
    .replace(/\b([A-Z]{3,5})_([A-Za-z0-9]+(?:_[A-Za-z0-9]+)*?)_\d{5,}\b/g, (_m, _mk: string, rest: string) => rest.replace(/_/g, ' '))
    .replace(/\bSeat_/g, '')
    .replace(/SeatDashboard/g, '')
    .replace(/^Game event: actor /i, ''))
    // lines stored or sent by older versions; the panels call these Food and Water
    .replace(/^Hungry(?= \(\d)/, 'Food low')
    .replace(/^Thirsty(?= \(\d)/, 'Water low')
    .replace(/_/g, ' ')
    .replace(/\s{2,}/g, ' ')
    .trim();

// --- ship ----------------------------------------------------------------------
export const ANNUNCIATORS = ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'] as const;
export const ANN_TITLE: Record<string, string> = {
  pwr: 'Power', wpn: 'Weapons', thr: 'Thrusters', shld: 'Shields', cool: 'Cooling', qdrv: 'Quantum drive',
  radr: 'Radar', prox: 'Proximity', hit: 'Hit', misl: 'Missile',
};
const POWER_KEYS: [string, string][] = [
  ['powerplants', 'Power plant'], ['engines', 'Engines'], ['weapons', 'Weapons'], ['shield_generators', 'Shield gen'],
  ['shield_emitters', 'Shield emit'], ['coolers', 'Coolers'], ['life_support', 'Life support'], ['sensors', 'Sensors'],
  ['gravity_generators', 'Gravity'],
];
const OPTIONAL_POWER = new Set(['gravity_generators', 'shield_emitters']);
const MODE_SHORT: Record<string, string> = { navigation: 'NAV', scm: 'SCM', stealth: 'STEALTH' };
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
/** Shield face labels by face count, clockwise from the nose (order assumed until verified in game). */
export const FACE_LABELS: Record<number, string[]> = {
  1: ['Bubble'],
  2: ['Front', 'Rear'],
  4: ['Front', 'Right', 'Rear', 'Left'],
  6: ['Front', 'Right', 'Rear', 'Left', 'Top', 'Bottom'],
};
export const faceLabel = (count: number, i: number) => FACE_LABELS[count]?.[i] ?? `Face ${i + 1}`;

export type Lamp = { key: string; level: 'off' | 'nominal' | 'warn' | 'bad' | 'unknown' | 'locked'; blink: boolean };

/** The weapons light stays "locked" this long after leaving: the game's zone and its light do not change in the same instant. */
export const ZONE_HOLD_MS = 4_000;
/**
 * In an armistice zone weapons are locked by the game, so weapons without power are no fault there. Only ever said
 * about the player themselves: the zone is read on their own PC and is not sent to anybody.
 */
export const weaponsLocked = (inZone: boolean, seenAt: number, now: number) => inZone || now - seenAt < ZONE_HOLD_MS;
export type Readout = { label: string; value: string; unit: string };
export type Ship = {
  /** Display model name, e.g. "Galaxy". */
  name: string;
  /** Raw class name for lookups, e.g. "RSI_Galaxy". */
  className: string;
  typeHint: string;
  maker: string;
  makerCode: string;
  mode: string;
  modeLabel: string;
  spooled: boolean;
  flight: { label: string; cls: 'landed' | 'gear' | 'flying' } | null;
  landed: boolean;
  gear: string;
  vtol: string;
  hull: number | null;
  shields: number | null;
  /** Per-face shield levels 0..100, clockwise from the nose. One entry = bubble shield. */
  faces: number[];
  speed: number | null;
  /** Compass heading in degrees (0 = north, clockwise); null where the game gives none that can be believed. */
  heading: number | null;
  /** In a quantum jump: faster than any ship flies. */
  quantum: boolean;
  /** Identifies the physical vehicle: its entity name when the game gives one, else class + name. Crew of one ship share it. */
  vehicleKey: string;
  altitude: number | null;
  g: number | null;
  gPeak: number | null;
  climb: number | null;
  /** Air density at the hull; 0 in space. */
  density: number | null;
  h2: number | null;
  qt: number | null;
  boost: number | null;
  boosting: boolean;
  readouts: Readout[];
  lamps: Lamp[];
  hasLamps: boolean;
  warnings: { key: string; level: 'warn' | 'bad' }[];
  power: { label: string; on: boolean }[];
  ifcs: { label: string; state: 'on' | 'armed' | 'off' }[];
  chips: string[];
  /** null = the ship sends nothing about itself. The game leaves a false out, so "not sent" by a live ship is off. */
  lights: boolean | null;
  preset: string;
  gimbalsLocked: boolean | null;
  weapons: { name: string; count: number; state: 'ready' | 'powered' | 'off' | 'locked' }[];
  cms: { label: string; amount: number }[];
};

const headingReadout = (h: number): Readout => ({ label: 'Heading', value: `${Math.round(h) % 360}°`, unit: COMPASS[Math.round(h / 45) % 8] });

/** A frame short of the heading keeps the one of just before (shared/location/heading.ts). */
function holdHeading(ship: Ship, who: string, at: number): Ship {
  const heading = heldHeading(`${who}|${ship.vehicleKey}`, ship.heading, at, ship.quantum);
  if (heading === ship.heading) return ship;
  const readouts = [...ship.readouts];
  // where it always stands: before the g-meter and the climb
  const after = readouts.findIndex((r) => r.label === 'G-force' || r.label === 'Climb');
  if (heading !== null) readouts.splice(after < 0 ? readouts.length : after, 0, headingReadout(heading));
  return { ...ship, heading, readouts };
}

export function buildShip(v: Obj, w: Obj | undefined, locked = false): Ship {
  const fl = v.flight ?? {};
  const ins = fl.instruments ?? {};
  const mode = enumShort(v.master_mode?.mode);
  const gear = enumShort(fl.state?.gear);
  const vtol = enumShort(fl.state?.vtol);
  const speed = num(ins.speed);
  const landed = truthy(fl.state?.is_landed);
  // Only a bare name-only vehicle state (no instruments at all) is treated as 'no data'.
  const live = !!(v.flight || v.power || v.shields || v.annunciators || v.master_mode);
  const flight: Ship['flight'] = !v.flight
    ? null
    : landed
      ? { label: 'Landed', cls: 'landed' }
      : gear === 'deployed'
        ? { label: 'Gear down', cls: 'gear' }
        : speed > 1
          ? { label: 'In flight', cls: 'flying' }
          : { label: 'Holding', cls: 'landed' };

  const readouts: Readout[] = v.flight ? [{ label: 'Speed', value: fmt(speed), unit: 'm/s' }] : [];
  // FLT_MAX (and anything absurd) is the game's "no reading".
  const sane = (x: unknown) => has(x) && Math.abs(num(x)) < 1e12;
  const alt = sane(ins.radar_altitude) ? num(ins.radar_altitude) : sane(ins.altitude) ? num(ins.altitude) : null;
  if (alt !== null) readouts.push(alt >= 10_000 ? { label: 'Altitude', value: (alt / 1000).toFixed(1), unit: 'km' } : { label: 'Altitude', value: fmt(alt), unit: 'm' });
  const quantum = speed > MAX_FLYING_SPEED;
  const heading = instrumentHeading(ins, quantum);
  if (heading !== null) readouts.push(headingReadout(heading));
  if (ins.g_meter) readouts.push({ label: 'G-force', value: num(ins.g_meter.current).toFixed(1), unit: 'g' });
  if (has(ins.vertical_speed_indicator)) readouts.push({ label: 'Climb', value: fmt(num(ins.vertical_speed_indicator)), unit: 'm/s' });

  const ann = v.annunciators ?? {};
  const lamps: Lamp[] = ANNUNCIATORS.map((key) => {
    const s = String(ann[key] ?? '');
    const level: Lamp['level'] = s.includes('MAJOR') ? 'bad' : s.includes('MINOR') ? 'warn' : s.includes('NOMINAL') ? 'nominal' : s.includes('OFF') ? 'off' : 'unknown';
    // the one place that decides: everything that counts warnings counts 'warn' and 'bad' only
    if (locked && key === 'wpn' && (level === 'warn' || level === 'bad')) return { key, level: 'locked', blink: false };
    return { key, level, blink: /FLASH|BLINK/.test(s) };
  });

  const settings = fl.settings ?? {};
  const ifcs = Object.keys(settings)
    .filter((k) => k.startsWith('ifcs_') && settings[k] && typeof settings[k] === 'object' && ('active' in settings[k] || 'enabled' in settings[k]))
    .map((k) => ({
      label: titleCase(k.slice(5).replace(/_/g, ' ')).replace(/^G /, 'G-').replace(/^Esp$/, 'ESP'),
      state: (truthy(settings[k]?.active) ? 'on' : truthy(settings[k]?.enabled) ? 'armed' : 'off') as 'on' | 'armed' | 'off',
    }));

  const chips: string[] = [];
  const door = enumShort(v.doors?.open_state);
  const lock = enumShort(v.doors?.lock_state);
  if (door) chips.push(`Doors ${door}`);
  if (lock) chips.push(titleCase(lock));
  if (truthy(v.lights_enabled)) chips.push('Lights on');

  const grouped = new Map<string, Ship['weapons'][number]>();
  for (const g of (w?.weapons ?? []) as Obj[]) {
    const state = truthy(g.ready_to_fire) ? 'ready' : truthy(g.is_powered) ? 'powered' : locked ? 'locked' : 'off';
    const name = weaponName(g.name);
    const key = `${name}|${state}`;
    const hit = grouped.get(key);
    if (hit) hit.count++;
    else grouped.set(key, { name, count: 1, state });
  }

  const className = stripEntityId(v.class_name || v.name || '');
  const names = shipNames(className, v.name || '', v.manufacturer);
  return {
    name: names.model,
    className,
    typeHint: typeof v.type === 'string' ? v.type : typeof v.vehicle_type === 'string' ? v.vehicle_type : '',
    maker: names.maker,
    makerCode: names.code,
    mode,
    modeLabel: MODE_SHORT[mode] ?? mode.toUpperCase(),
    spooled: truthy(v.master_mode?.spooled),
    flight,
    landed,
    gear,
    vtol,
    hull: has(v.health) ? ratioPct(v.health) : live ? 0 : null,
    shields: v.shields ? ratioPct(v.shields.level) : null,
    faces: Array.isArray(v.shields?.faces) ? v.shields.faces.map((f: unknown) => ratioPct(f)) : [],
    speed: v.flight ? speed : null,
    heading,
    quantum,
    vehicleKey: typeof v.name === 'string' && v.name ? v.name : `${className}|${names.model}`,
    // A tank the snapshot does not carry is unknown, not empty: only a reported value can read low.
    altitude: alt,
    g: ins.g_meter ? num(ins.g_meter.current) : null,
    gPeak: ins.g_meter && has(ins.g_meter.max) ? num(ins.g_meter.max) : null,
    // in the air a ship at a station may send none at all: unknown, never 0. On the ground none means standing still
    climb: !fl.instruments ? null : has(ins.vertical_speed_indicator) ? num(ins.vertical_speed_indicator) : landed ? 0 : null,
    density: fl.instruments ? num(ins.atmospheric_density) : null,
    h2: fl.instruments && has(ins.hydrogen_fuel) ? ratioPct(ins.hydrogen_fuel) : null,
    // Sent since 5.0.205; older builds leave it out, which means unknown, never 0%.
    qt: fl.instruments && has(ins.quantum_fuel) ? ratioPct(ins.quantum_fuel) : null,
    boost: ins.boost ? ratioPct(ins.boost.reserves) : null,
    boosting: truthy(ins.boost?.engaged),
    readouts,
    lamps,
    hasLamps: !!v.annunciators,
    warnings: lamps.filter((l) => (l.key === 'misl' ? l.level === 'bad' && l.blink : l.level === 'warn' || l.level === 'bad')).map((l) => ({ key: l.key, level: l.level as 'warn' | 'bad' })),
    power: v.power ? POWER_KEYS.filter(([k]) => !OPTIONAL_POWER.has(k) || k in v.power).map(([k, label]) => ({ label, on: truthy(v.power[k]) })) : [],
    ifcs,
    chips,
    lights: truthy(v.lights_enabled) || (live ? false : null),
    preset: w?.preset_name || '',
    gimbalsLocked: w?.settings ? truthy(w.settings.gimbals_locked) : null,
    weapons: [...grouped.values()],
    cms: ((w?.countermeasures ?? []) as Obj[]).map((c) => ({ label: titleCase(enumShort(c.type)) || 'CM', amount: num(c.amount) })),
  };
}

// --- player row ----------------------------------------------------------------
export type Flag = { label: string; level: 'warn' | 'bad' };
export type Condition = 'ok' | 'downed' | 'dead';
/** What the Auto tab should lead with. */
export type Context = 'ship' | 'foot' | 'downed' | 'dead';
export type Row = {
  live: Live;
  id: string;
  name: string;
  initial: string;
  hue: number;
  status: 'In ship' | 'On foot' | 'EVA' | 'Seated' | 'Unknown';
  statusCls: 'ship' | 'foot' | 'eva';
  condition: Condition;
  /** When the downed/dead state started (ISO), if known from the event timeline. */
  conditionAt: string | null;
  context: Context;
  seat: string;
  /** The game's id of that seat, for its place on the ship. Never shown. */
  seatId: string;
  role: string;
  health: number | null;
  oxygen: number | null;
  hunger: number | null;
  thirst: number | null;
  bodyTemp: number;
  heartRate: number;
  env: { label: string; value: string; level?: Level }[];
  balance: string;
  signal: 'ok' | 'warn' | 'lost';
  flags: Flag[];
  flagged: boolean;
  flagCls: '' | 'f-warn' | 'f-bad';
  ship: Ship | null;
  /** Seated in a vehicle that sends no telemetry of its own (ground vehicles): what the seat name says. */
  vehicle: { name: string; maker: string } | null;
  /** ISO time the current vehicle was boarded, if the timeline still has that event. */
  boardedAt: string | null;
};

const DOWNED_TYPES = new Set(['game_actor_downed', 'player_downed']);
const DEAD_TYPES = new Set(['game_actor_dead', 'player_dead', 'health_zero']);
const CLEAR_TYPES = new Set(['game_actor_respawn', 'player_respawn', 'game_actor_spawn', 'game_actor_revived', 'player_revived']);

/**
 * Downed / dead is not a snapshot field. It is derived from the newest relevant timeline event:
 * dead -> 'dead', downed -> 'downed'. It clears on a respawn/revive/spawn event, as soon as the
 * snapshot shows health back above 0, or when the event is older than 15 minutes.
 * With no event at all, health at exactly 0 still reads as downed.
 */
export function deriveCondition(health: number | null, events: BoardEvent[], now: number): { condition: Condition; at: string | null } {
  let condition: Condition = 'ok';
  let at: string | null = null;
  // `events` is newest first.
  for (const e of events) {
    if (CLEAR_TYPES.has(e.type)) break;
    if (now - Date.parse(e.at) > DOWN_STATE_MS) break;
    if (DEAD_TYPES.has(e.type) && e.type !== 'health_zero') {
      condition = 'dead';
      at = e.at;
      break;
    }
    if (DOWNED_TYPES.has(e.type)) {
      condition = 'downed';
      at = e.at;
      break;
    }
  }
  if (condition !== 'ok' && health !== null && health > 0) return { condition: 'ok', at: null };
  if (condition === 'ok' && health === 0) return { condition: 'downed', at: null };
  return { condition, at };
}

export function buildRow(p: Live, opts: { now: number; events: BoardEvent[]; alerts?: BoardEvent[]; showBalance?: boolean; alertMs?: number; /** weaponsLocked: your own row only */ locked?: boolean }): Row {
  const { now } = opts;
  const mine = opts.events.filter((e) => e.userId === p.userId);
  const a = p.snapshot?.actor ?? {};
  const v = p.snapshot?.vehicle?.state;
  const ship = v && (v.name || v.class_name) ? holdHeading(buildShip(v, p.snapshot?.weapons, opts.locked), `${p.userId}|${p.clientId}`, Date.parse(p.capturedAt)) : null;
  const loco = enumShort(a.state?.locomotion);
  const bySeat = !ship && loco === 'seated' ? seatVehicle(a.state?.seat_name) : null;
  const status: Row['status'] = ship ? 'In ship' : loco === 'eva' ? 'EVA' : loco === 'seated' ? 'Seated' : loco === 'on foot' ? 'On foot' : 'Unknown';
  const health = gaugePct(a.vitals?.health);
  const oxygen = gaugePct(a.vitals?.oxygen);
  const name = p.username ?? p.userId.slice(0, 8);
  const age = now - Date.parse(p.receivedAt);
  const { condition, at: conditionAt } = deriveCondition(health, mine, now);

  const flags: Flag[] = [];
  if (condition === 'dead') flags.push({ label: 'Dead', level: 'bad' });
  else if (condition === 'downed') flags.push({ label: 'Downed', level: 'bad' });
  else if (health !== null && health < 25) flags.push({ label: `Health ${health}%`, level: 'bad' });
  if (oxygen !== null && oxygen < 25) flags.push({ label: `O₂ ${oxygen}%`, level: 'bad' });
  if (ship && ship.hull !== null && ship.hull < 30) flags.push({ label: `Hull ${ship.hull}%`, level: 'bad' });
  if (ship?.warnings.some((x) => x.level === 'bad')) flags.push({ label: 'Master warning', level: 'bad' });
  const recent = (opts.alerts ?? []).find((e) => e.userId === p.userId && now - Date.parse(e.at) < (opts.alertMs ?? 10 * 60_000));
  if (recent && !flags.length) flags.push({ label: evText(recent.summary), level: 'warn' });

  const env: Row['env'] = [];
  const e = a.environment;
  if (e) {
    if (has(e.external_temperature) && num(e.external_temperature) > -273) env.push({ label: 'Outside', value: `${num(e.external_temperature).toFixed(1)} °C` });
    env.push({ label: 'Atmosphere', value: truthy(e.breathable_atmosphere) ? 'Breathable' : 'Not breathable' });
    if (has(e.ambient_radiation_rate)) env.push({ label: 'Radiation', value: `${num(e.ambient_radiation_rate).toFixed(2)}/s`, level: num(e.ambient_radiation_rate) > 1 ? 'bad' : undefined });
  }
  if (has(a.vitals?.gravity)) env.push({ label: 'Gravity', value: `${num(a.vitals.gravity).toFixed(2)} g` });
  if (has(a.vitals?.pressure)) env.push({ label: 'Pressure', value: `${num(a.vitals.pressure).toFixed(2)} atm` });
  if (num(a.vitals?.intoxication_level) > 0) env.push({ label: 'Intoxication', value: `${ratioPct(a.vitals.intoxication_level)}%`, level: 'warn' });

  let boardedAt: string | null = null;
  if (ship) {
    for (const ev of mine) {
      if (ev.type === 'vehicle_exited') break;
      if (ev.type === 'vehicle_entered') {
        boardedAt = ev.at;
        break;
      }
    }
  }

  return {
    live: p,
    id: p.userId,
    name,
    initial: (name.replace(/[^a-z0-9]/gi, '')[0] ?? '?').toUpperCase(),
    hue: hue(name),
    status,
    statusCls: ship ? 'ship' : status === 'EVA' ? 'eva' : 'foot',
    condition,
    conditionAt,
    context: condition !== 'ok' ? condition : ship ? 'ship' : 'foot',
    seat: seatName(a.state?.seat_name),
    seatId: seatId(a.state?.seat_name),
    role: titleCase(enumShort(a.state?.crew_role)),
    health,
    oxygen,
    hunger: gaugePct(a.vitals?.hunger),
    thirst: gaugePct(a.vitals?.thirst),
    bodyTemp: num(a.vitals?.body_temperature?.current),
    // the game sends it with a dozen decimals
    heartRate: Math.round(num(a.vitals?.heart_rate)),
    env,
    // Wallet balance is private: only ever shown on your own board.
    balance: opts.showBalance && has(a.state?.uec_balance) ? `${fmt(num(a.state.uec_balance))} aUEC` : '',
    signal: age < 10_000 ? 'ok' : age < 30_000 ? 'warn' : 'lost',
    flags,
    flagged: flags.length > 0,
    flagCls: flags.some((f) => f.level === 'bad') ? 'f-bad' : flags.length ? 'f-warn' : '',
    ship,
    vehicle: bySeat ? { name: bySeat.name, maker: bySeat.maker } : null,
    boardedAt,
  };
}

// --- events --------------------------------------------------------------------
export type EventKind = 'ship' | 'flight' | 'combat' | 'vitals' | 'power' | 'warn' | 'crew' | 'info';
const EVENT_KIND: Record<string, EventKind> = {
  vehicle_entered: 'ship', vehicle_exited: 'ship', ship_serviced: 'ship', ship_service_possible: 'ship', landed: 'flight', took_off: 'flight', landing_gear: 'flight',
  master_mode_changed: 'flight', quantum_spool: 'flight', quantum_jump: 'flight', quantum_arrived: 'flight',
  shields_down: 'combat', shields_up: 'combat', vehicle_damaged: 'combat', countermeasure_used: 'combat',
  power_changed: 'power', annunciator_warning: 'warn', low_health: 'vitals', low_oxygen: 'vitals', health_zero: 'vitals',
  atmosphere_changed: 'vitals', seat_changed: 'crew', crew_role_changed: 'crew', locomotion_changed: 'crew',
  game_actor_downed: 'vitals', player_downed: 'vitals', game_actor_dead: 'vitals', player_dead: 'vitals', player_respawn: 'vitals',
};
const EVENT_TAG: Record<string, string> = {
  vehicle_entered: 'Boarded', vehicle_exited: 'Left ship', ship_serviced: 'Services', ship_service_possible: 'Services', landed: 'Landed', took_off: 'Take-off', landing_gear: 'Gear',
  master_mode_changed: 'Mode', quantum_spool: 'Quantum', quantum_jump: 'Quantum', quantum_arrived: 'Quantum',
  shields_down: 'Shields', shields_up: 'Shields', vehicle_damaged: 'Damage', countermeasure_used: 'Counter',
  power_changed: 'Power', annunciator_warning: 'Warning', low_health: 'Health', low_oxygen: 'Oxygen', health_zero: 'Health',
  atmosphere_changed: 'Atmo', seat_changed: 'Seat', crew_role_changed: 'Crew', locomotion_changed: 'Movement',
  game_actor_downed: 'Downed', player_downed: 'Downed', game_actor_dead: 'Dead', player_dead: 'Dead', player_respawn: 'Respawn',
  game_actor_enter_seat: 'Seat', game_actor_leave_seat: 'Seat', actor_telemetry_lost: 'Signal',
  actor_telemetry_started: 'Signal', atmosphere_entered: 'Atmo', atmosphere_exited: 'Atmo', quantum_drive_ready: 'Quantum', quantum_drive_warning: 'Quantum',
  doors_changed: 'Doors', doors_lock_changed: 'Doors', lights_toggled: 'Lights', weapon_preset_changed: 'Weapons', balance_changed: 'Wallet',
  low_hunger: 'Food', low_thirst: 'Water', low_fuel: 'Fuel',
};
/** Plain wording for raw game events whose client summary is only the enum name. */
const EVENT_TEXT: Record<string, string> = {
  game_actor_downed: 'Incapacitated', player_downed: 'Incapacitated', game_actor_dead: 'Died', player_dead: 'Died',
  game_actor_enter_seat: 'Took a seat', game_actor_leave_seat: 'Left the seat', game_actor_respawn: 'Respawned', game_actor_spawn: 'Spawned',
};
/** Capitalised, except the game's own currency name (aUEC). */
const upperFirst = (s: string) => (s.startsWith('aUEC') ? s : s.charAt(0).toUpperCase() + s.slice(1));
/** Plain wording where the client's summary shows the game's own constants. */
const roleOrMode = (e: BoardEvent): string | undefined => {
  const to = typeof e.data?.to === 'string' ? e.data.to.replace(/_/g, ' ').toLowerCase() : '';
  if (e.type === 'crew_role_changed' && to) return crewRoleText(to);
  if (e.type === 'master_mode_changed' && to) return `Switched to ${MODE_SHORT[to] ?? to}`;
  return undefined;
};
/**
 * An event's line as people read it, wherever it is shown. A Game.log line is already in shown names
 * (feed-view.ts), and its underscores belong to people's names, so it stays as it is.
 */
export const eventText = (e: { type: string; summary: string }): string => (e.type.startsWith('log_') ? e.summary : evText(e.summary));
export type EventView = {
  key: string; type: string; kind: EventKind; tag: string; text: string; at: string; severity: 'info' | 'warn' | 'alert'; user: string;
  /** A possible ship service he can answer (own events only). */
  service?: { id: string; answer?: 'yes' | 'no' };
  /** Names inside `text` that may have a page on the website. */
  names?: NameRef[];
};
/** The names a Game.log line came with, and the ship of a telemetry line by its class. */
function namesOf(e: BoardEvent): NameRef[] | undefined {
  const own = e.data?.names;
  const list: NameRef[] = e.type.startsWith('log_') && Array.isArray(own) ? (own as NameRef[]) : [];
  const ship = e.vehicle;
  if (ship?.name && ship.className) return [...list, { text: ship.name, kind: 'ship', id: ship.className }];
  return list.length ? list : undefined;
}
export const eventView = (e: BoardEvent): EventView => ({
  key: `${e.userId}:${e.id}:${e.at}`,
  type: e.type,
  kind: EVENT_KIND[e.type] ?? (e.type.startsWith('game_actor') ? 'crew' : 'info'),
  tag: ((e.type.startsWith('local_') || e.type.startsWith('log_')) && String(e.data?.tag ?? '')) || EVENT_TAG[e.type] || titleCase(e.type.replace(/^game_/, '').replace(/_/g, ' ')),
  text: upperFirst(roleOrMode(e) ?? ((/^Game event:/i.test(e.summary) && EVENT_TEXT[e.type]) || eventText(e).replace(/^Power: /, ''))),
  at: e.at,
  severity: e.severity === 'alert' ? 'alert' : e.severity === 'warn' ? 'warn' : 'info',
  user: e.username ?? '',
  ...(namesOf(e) ? { names: namesOf(e) } : {}),
  ...(e.type === 'ship_service_possible' && typeof e.data?.serviceId === 'string'
    ? { service: { id: e.data.serviceId, ...(e.data.answer === 'yes' || e.data.answer === 'no' ? { answer: e.data.answer } : {}) } }
    : {}),
});
/**
 * Back-and-forth state that means little one change at a time: hopping on a pad (take-off / landing a few seconds
 * apart) and walking along an armistice zone's edge. `gapMs`: the most between two changes that still fold.
 */
const TOGGLES: Record<string, { group: string; gapMs: number; tag: string; text: (newest: EventView) => string }> = {
  took_off: { group: 'pad', gapMs: 30_000, tag: 'Pad', text: (v) => `Took off and landed · now ${v.type === 'landed' ? 'landed' : 'flying'}` },
  landed: { group: 'pad', gapMs: 30_000, tag: 'Pad', text: (v) => `Took off and landed · now ${v.type === 'landed' ? 'landed' : 'flying'}` },
  local_armistice: { group: 'armistice', gapMs: 5 * 60_000, tag: 'Armistice', text: (v) => `In and out of an armistice zone · now ${/^Entered/i.test(v.text) ? 'inside' : 'outside'}` },
};
/**
 * Newest-first views with runs folded into one: the same line again (a flickering warning light), and back-and-forth
 * runs (pad hops, an armistice zone's edge), which read "Took off and landed · now landed ×3".
 */
export function foldEvents(views: EventView[]): Array<EventView & { times: number }> {
  const out: Array<EventView & { times: number; toggleAt?: string }> = [];
  for (const v of views) {
    const last = out[out.length - 1];
    const tl = last && TOGGLES[last.type], tv = TOGGLES[v.type];
    if (last && last.type === v.type && last.text === v.text && !v.service && !(tv && last.times > 1 && last.toggleAt)) last.times++;
    else if (last && tl && tv && tl.group === tv.group && last.user === v.user && Date.parse(last.toggleAt ?? last.at) - Date.parse(v.at) <= tv.gapMs) {
      // Folded: keep the newest change's time, wording from the newest state; count every change.
      if (last.times === 1 && !last.toggleAt) Object.assign(last, { tag: tl.tag, text: tl.text(last) });
      last.times++;
      last.toggleAt = v.at;
    } else out.push({ ...v, times: 1 });
  }
  return out.map(({ toggleAt: _t, ...v }) => v);
}
/** Raw game events duplicate a derived event that says the same thing better; keep them out of tickers. */
export const isNoiseEvent = (e: BoardEvent) => e.type === 'game_actor_enter_seat' || e.type === 'game_actor_leave_seat' || e.type === 'locomotion_changed' || e.type === 'seat_changed' || (e.type === 'crew_role_changed' && /UNSPEC|NONE/.test(String(e.data?.to)));

// --- session -------------------------------------------------------------------
export type SessionStats = {
  /** Oldest event still in the timeline (the server keeps the last 30 per player). */
  since: string | null;
  counts: { label: string; value: number; tone: Tone }[];
  ships: { name: string; at: string }[];
  alerts: number;
};
export function sessionStats(events: BoardEvent[]): SessionStats {
  const n = (...types: string[]) => events.filter((e) => types.includes(e.type)).length;
  const ships: SessionStats['ships'] = events
    .filter((e) => e.type === 'vehicle_entered')
    .map((e) => ({ name: shipNames(String(e.vehicle?.className ?? e.data?.className ?? ''), String(e.data?.name ?? '')).model, at: e.at }));
  return {
    // Game.log moments on your own page can be older than the telemetry stream: the session starts with the stream.
    since: ((tele) => (tele.length ? tele[tele.length - 1].at : null))(events.filter((e) => !e.type.startsWith('log_'))),
    counts: [
      { label: 'Ships boarded', value: ships.length, tone: 'acc' },
      { label: 'Take-offs', value: n('took_off'), tone: 'acc' },
      { label: 'Landings', value: n('landed'), tone: 'acc' },
      { label: 'Mode changes', value: n('master_mode_changed'), tone: 'acc' },
      { label: 'Shields down', value: n('shields_down'), tone: 'bad' },
      { label: 'Warning lights', value: n('annunciator_warning'), tone: 'warn' },
      { label: 'Downed', value: n('game_actor_downed', 'player_downed'), tone: 'bad' },
      { label: 'Deaths', value: n('game_actor_dead', 'player_dead'), tone: 'bad' },
    ],
    ships,
    alerts: events.filter((e) => e.severity === 'alert').length,
  };
}

// --- shared drawing helpers --------------------------------------------------------
/**
 * Shield face colour for a 0..100 level, as a theme colour. Stepped on purpose, so two faces at different
 * levels never read as the same: the theme's shield colour while healthy, then the fixed warning colours
 * (amber, orange, red), which every theme keeps.
 */
export const shieldFaceColor = (level: number) =>
  level >= 63 ? 'var(--tl-shield)' : level >= 45 ? 'var(--tl-warn)' : level >= 20 ? 'color-mix(in oklab, var(--tl-warn) 45%, var(--tl-bad))' : 'var(--tl-bad)';

/** Inline icons (24x24 stroke paths): no icon dependency needed. */
export const IC: Record<string, string> = {
  auto: 'M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3M12 8.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM6 6l1.8 1.8M16.2 16.2 18 18M18 6l-1.8 1.8M7.8 16.2 6 18',
  ship: 'M12 2.5 19 20l-7-4-7 4 7-17.5z',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5c0-3.6 3.3-5.5 7.5-5.5s7.5 1.9 7.5 5.5',
  cam: 'M3.5 7.5h11v9h-11zM14.5 10.5l6-3v9l-6-3z',
  org: 'M12 3 4 7v5.5c0 4 3.4 7 8 8.5 4.6-1.5 8-4.5 8-8.5V7l-8-4zM8.5 12.5 12 9l3.5 3.5M8.5 16l3.5-3.5 3.5 3.5',
  party: 'M9 11.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 19.5c0-3.2 2.9-5 6.5-5s6.5 1.8 6.5 5M16 5a3.3 3.3 0 0 1 0 6.3M18 14.9c2.1.7 3.5 2.2 3.5 4.6',
  eva: 'M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM3 12c0-2.2 4-4 9-4s9 1.8 9 4-4 4-9 4-9-1.8-9-4z',
  alert: 'M12 3.5 2.5 20h19L12 3.5zM12 10v4.5M12 17.2v.3',
  heart: 'M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0 1 12 7.2a4.2 4.2 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z',
  pulse: 'M2.5 12h4l2.5-6 4 12 2.5-6h6',
  cross: 'M9 3.5h6V9h5.5v6H15v5.5H9V15H3.5V9H9z',
  o2: 'M8 11.5a4 4 0 0 1 8 0V19a1.5 1.5 0 0 1-1.5 1.5h-5A1.5 1.5 0 0 1 8 19zM12 7.5v-4M9 3.5h6M8 14h8',
  drop: 'M12 3s-6.5 7.2-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10.2 12 3 12 3z',
  food: 'M5 3v5a3 3 0 0 0 6 0V3M8 3v18M18.5 21V3c-2.5 1.5-4 4.5-4 9h4',
  thermo: 'M10 13.8V5.5a2 2 0 0 1 4 0v8.3a4 4 0 1 1-4 0zM12 10v7',
  bolt: 'M13 2.5 5 13.5h6l-1 8 8-11h-6l1-8z',
  shield: 'M12 3l7 3v5.2c0 4.3-2.9 7.8-7 9.8-4.1-2-7-5.5-7-9.8V6l7-3z',
  target: 'M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM12 2v5M12 17v5M2 12h5M17 12h5',
  land: 'M4 20.5h16M12 4v11M7 10.5l5 5 5-5',
  takeoff: 'M4 20.5h16M12 16V4.5M7 9.5l5-5 5 5',
  dot: 'M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z',
  list: 'M8 6.5h12M8 12h12M8 17.5h12M4 6.5h.5M4 12h.5M4 17.5h.5',
  chart: 'M4 20V10M10 20V4M16 20v-7M21 20H3',
  skull: 'M12 3.5a7 7 0 0 0-4.5 12.4V19h9v-3.1A7 7 0 0 0 12 3.5zM9.5 11.5v.5M14.5 11.5v.5M10.5 19v-2M13.5 19v-2',
  back: 'M15 5l-7 7 7 7',
  next: 'M9 5l7 7-7 7',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20.5 20.5 16 16',
  lock: 'M7.5 11V8a4.5 4.5 0 0 1 9 0v3M5.5 11h13v9.5h-13z',
  radar: 'M12 3a9 9 0 1 0 9 9M12 7.5a4.5 4.5 0 1 0 4.5 4.5M12 12l7-7',
};
export const EVENT_KIND_ICON: Record<EventKind, string> = {
  ship: 'ship', flight: 'takeoff', combat: 'shield', vitals: 'heart', power: 'bolt', warn: 'alert', crew: 'user', info: 'dot',
};
