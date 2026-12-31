/**
 * What a display may be told. Everything is built field by field from a list: something new from the game or the server
 * reaches a display only after somebody has added it here (test/display/clean.test.ts).
 *
 * Never: sign-in tokens, account or client ids, the game's entity numbers, positions, room codes, the wallet.
 * People, ships and events get keys that are made up when the app starts (`key`).
 */
import { resolvePlace } from '../places';
import type { LocalPageData, PageEvent } from '../telemetry/page-types';
import type { Trip, TripPlace } from '../telemetry/trip';
import type { GearBody, GearSet } from '../telemetry/gear-set';
import type { Injuries } from '../telemetry/injuries';
import type { LiveGear } from '../telemetry/live-gear';
import { KIT_SLOTS, type KitSlot, type KitView } from '../telemetry/kit';
import { ANNUNCIATORS, type Obj } from '../telemetry/live-model';

/** The same id gives the same key as long as the app runs; nobody can go back from the key. */
export type KeyOf = {
  /** `p` + 16 letters and digits */
  person: (id: string) => string;
  /** digits only, for the places where the game has its entity number */
  entity: (id: string) => string;
};

const obj = (v: unknown): Obj => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : {});
const list = (v: unknown, max: number): Obj[] => (Array.isArray(v) ? v.slice(0, max).map(obj) : []);
/** Numbers as the game sends them: some come as text. */
const number = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};
const flag = (v: unknown): boolean | undefined => (v === true || v === 'true' ? true : v === false || v === 'false' ? false : undefined);
/** Entity numbers become zeros: the panels take them off by their shape. Coordinates behind an id too. */
const text = (v: unknown, max = 96): string | undefined => (typeof v === 'string' ? v.replace(/_\d{5,}/g, '_00000').replace(/\d{9,}/g, '').slice(0, max) : undefined);
const time = (v: unknown): string | undefined => (typeof v === 'string' && v.length <= 40 && Number.isFinite(Date.parse(v)) ? v : undefined);

type Read = (v: unknown) => unknown;
/** Only the fields named in `shape`; what is not there stays away (a missing number means 0 in the game's data). */
function pick(raw: unknown, shape: Record<string, Read>): Obj {
  const from = obj(raw);
  const out: Obj = {};
  for (const [name, read] of Object.entries(shape)) {
    if (from[name] === undefined || from[name] === null) continue;
    const v = read(from[name]);
    if (v !== undefined) out[name] = v;
  }
  return out;
}
const part = (shape: Record<string, Read>): Read => (v) => pick(v, shape);
const same = (names: readonly string[], read: Read): Record<string, Read> => Object.fromEntries(names.map((n) => [n, read]));
/** Switches by name (the ship's systems). */
const switches = (v: unknown): Obj => pick(v, same(Object.keys(obj(v)).filter((k) => /^[a-z_]{1,32}$/.test(k)).slice(0, 24), flag));
const assists = (v: unknown): Obj => pick(v, same(Object.keys(obj(v)).filter((k) => /^ifcs_[a-z_]{1,32}$/.test(k)).slice(0, 24), (x) => (typeof x === 'object' ? pick(x, { active: flag, enabled: flag }) : undefined)));

const gauge = part({ current: number, max: number });
const INSTRUMENTS = {
  ...same(['speed', 'radar_altitude', 'altitude', 'heading', 'vertical_speed_indicator', 'atmospheric_density', 'hydrogen_fuel', 'quantum_fuel'], number),
  g_meter: gauge,
  boost: part({ reserves: number, engaged: flag }),
};
const VEHICLE: Record<string, Read> = {
  class_name: text, manufacturer: text, type: text, vehicle_type: text, health: number, lights_enabled: flag,
  master_mode: part({ mode: text, spooled: flag }),
  flight: part({ state: part({ gear: text, vtol: text, is_landed: flag }), instruments: part(INSTRUMENTS), settings: assists }),
  annunciators: part(same(ANNUNCIATORS, text)),
  doors: part({ open_state: text, lock_state: text }),
  power: switches,
  shields: part({ level: number, faces: (v) => (Array.isArray(v) ? v.slice(0, 8).map((f) => number(f) ?? 0) : undefined) }),
};
const WEAPONS: Record<string, Read> = {
  preset_name: text,
  settings: part({ gimbals_locked: flag }),
  weapons: (v) => list(v, 64).map((w) => pick(w, { name: text, ready_to_fire: flag, is_powered: flag })),
  countermeasures: (v) => list(v, 16).map((c) => pick(c, { type: text, amount: number })),
};
const ACTOR: Record<string, Read> = {
  state: part({ locomotion: text, seat_name: text, crew_role: text }),
  vitals: part({ ...same(['health', 'oxygen', 'hunger', 'thirst'], gauge), ...same(['heart_rate', 'gravity', 'pressure', 'intoxication_level'], number), body_temperature: part({ current: number }) }),
  environment: part({ external_temperature: number, breathable_atmosphere: flag, ambient_radiation_rate: number }),
};

/** A vehicle's own part. Its name keeps the shape the panels tell crews by, with a made-up number. */
export function cleanVehicle(raw: unknown, key: KeyOf): Obj {
  const v = pick(raw, VEHICLE);
  const name = obj(raw).name;
  const id = typeof name === 'string' ? /_(\d{5,})$/.exec(name) : null;
  const plain = text(name);
  if (plain) v.name = id ? `${text((name as string).slice(0, id.index))}_${key.entity(id[1])}` : plain;
  return v;
}

export function cleanSnapshot(raw: unknown, key: KeyOf): Obj {
  const s = obj(raw);
  const out: Obj = {};
  if (s.actor) out.actor = pick(s.actor, ACTOR);
  if (s.vehicle) out.vehicle = { state: cleanVehicle(obj(s.vehicle).state, key) };
  if (s.weapons) out.weapons = pick(s.weapons, WEAPONS);
  return out;
}

/** The map's own id for a place. The game's id may hold a room code or coordinates; `near`: only the area is known. */
export function cleanPlace(raw: unknown): (TripPlace & { near?: true }) | null {
  const p = obj(raw);
  if (typeof p.id !== 'string' && typeof p.name !== 'string') return null;
  const hit = resolvePlace(p.id) ?? resolvePlace(p.name);
  return { id: hit?.place.id ?? '', name: text(p.name) ?? '', ...(hit?.match === 'area' ? { near: true as const } : {}) };
}

const KINDS = /^[a-z][a-z0-9_]{0,39}$/;
/**
 * Events. The app's own Game.log lines stay out (they name other players), and so does everything about money.
 * `own`: the timeline of this PC; a board's events say whose they are by key.
 */
export function cleanEvents(raw: unknown, key: KeyOf, own = false): PageEvent[] {
  const out: PageEvent[] = [];
  for (const e of list(raw, 200)) {
    const at = time(e.at);
    if (typeof e.type !== 'string' || !KINDS.test(e.type) || !at || e.type === 'balance_changed' || e.type.startsWith('log_')) continue;
    if (/\baUEC\b/i.test(String(e.summary ?? ''))) continue;
    if (!own && typeof e.userId !== 'string') continue;
    out.push({
      id: key.person(`event ${String(e.id)}`), type: e.type, at, severity: e.severity === 'alert' || e.severity === 'warn' ? e.severity : 'info', summary: text(e.summary, 200) ?? '',
      data: pick(e.data, { to: text, tag: text }),
      ...(own ? {} : { userId: key.person(e.userId) }),
    } as PageEvent);
  }
  return out;
}

const words = (v: unknown, max = 96): string => text(v, max) ?? '';

export function cleanLocal(raw: LocalPageData | null, key: KeyOf): LocalPageData | null {
  if (!raw) return null;
  const { quantum: q, trip: t, where: w, contract: c, game: g, lastShip: l } = raw;
  const trip: Trip | null = t && {
    stage: t.stage, origin: cleanPlace(t.origin), target: cleanPlace(t.target), charge: number(t.charge) ?? 0, progress: number(t.progress) ?? null, eta: number(t.eta) ?? null,
    distance: number(t.distance) ?? null, speed: number(t.speed) ?? null, joined: t.joined === true, since: number(t.since) ?? 0,
  };
  return {
    quantum: q && { phase: q.phase, spool: number(q.spool) ?? 0, calibration: number(q.calibration) ?? 0 },
    trip,
    where: w && { path: w.path.slice(-8).map(cleanPlace).filter((p): p is TripPlace => !!p), law: words(w.law), armistice: w.armistice === true },
    operator: words(raw.operator, 24),
    crime: number(raw.crime) ?? null,
    contract: c && { title: words(c.title, 200), from: words(c.from), step: words(c.step, 300), done: number(c.done) ?? 0, total: number(c.total) ?? 0, endsAt: number(c.endsAt) ?? null },
    game: g && { stage: words(g.stage, 24), menu: g.menu === true, mode: words(g.mode, 40) },
    lastShip: l ? { vehicle: cleanVehicle(l.vehicle, key), place: words(l.place), leftAt: number(l.leftAt) ?? 0, destroyedAt: number(l.destroyedAt) ?? null } : null,
  };
}

// --- answers of the server ----------------------------------------------------------------------------------------

const TAG = /^[A-Za-z0-9_-]{1,32}$/;
const name = (v: unknown, or: string): string => (typeof v === 'string' ? v.slice(0, 64) : '') || or;

export const cleanOrgs = (body: unknown): Obj => ({
  orgs: list(obj(body).orgs, 50).filter((o) => TAG.test(String(o.tag))).map((o) => ({ tag: o.tag, name: name(o.name, o.tag), isMain: o.isMain === true })),
});

/** The roster of an org and the order its officers gave it. */
export function cleanOrg(body: unknown, key: KeyOf): Obj {
  const b = obj(body);
  const roster = obj(b.roster);
  const layout = b.layout ? obj(b.layout) : null;
  const person = (v: unknown) => (typeof v === 'string' ? key.person(v) : null);
  const ship = (v: unknown) => (typeof v === 'string' && v ? key.person(`ship ${v}`) : null);
  return {
    roster: {
      members: list(roster.members, 500).filter((m) => typeof m.userId === 'string').map((m) => ({
        ...pick(m, { status: text, health: number, o2: number, crewRole: text }), userId: person(m.userId), name: name(m.name, 'Member'), shipKey: ship(m.shipKey),
      })),
      ships: list(roster.ships, 200).filter((s) => typeof s.key === 'string').map((s) => ({
        className: text(s.className) ?? '', name: '', hull: number(s.hull) ?? null, shields: number(s.shields) ?? null, key: ship(s.key),
        faces: Array.isArray(s.faces) ? s.faces.slice(0, 8).map((f) => number(f) ?? 0) : [],
      })),
    },
    layout: layout && {
      entries: list(layout.entries, 500).flatMap((e): Obj[] =>
        e.kind === 'member' && typeof e.userId === 'string' ? [{ kind: 'member', userId: person(e.userId) }]
        : e.kind === 'ship' && typeof e.shipClass === 'string' ? [{ kind: 'ship', shipClass: text(e.shipClass), expanded: e.expanded === true }] : []),
      shipsExpandedByDefault: layout.shipsExpandedByDefault !== false,
    },
    selfId: person(b.selfId),
  };
}

/** A person's place on the map, as far as the server says it to this player: which place, never where exactly. */
function cleanPosition(raw: unknown): Obj {
  const p = obj(raw);
  const place = cleanPlace(p.place);
  const t = obj(p.trip);
  return {
    source: p.source === 'telemetry' ? 'telemetry' : '', place, placeApprox: p.placeApprox === true || !!place?.near, seenAt: time(p.seenAt), placeAt: time(p.placeAt),
    ...(p.trip ? { trip: { ...pick(t, { phase: text, picked: flag, joined: flag, totalM: number, remainingM: number, etaSeconds: number, updatedAt: time }), from: cleanPlace(t.from), to: cleanPlace(t.to) } } : {}),
  };
}

/** The gear somebody shares with this board (live-gear.ts): class names by place, the hurt limbs, the body. */
export function cleanGear(raw: unknown): LiveGear | undefined {
  const g = obj(raw);
  const from = obj(g.slots);
  const slots: LiveGear['slots'] = {};
  for (const slot of KIT_SLOTS) if (slot !== 'hand' && typeof from[slot] === 'string' && isClass(from[slot] as string)) slots[slot] = from[slot] as string;
  const hurt = obj(g.injuries);
  const injuries = Object.fromEntries(PARTS.filter((p) => [1, 2, 3].includes(hurt[p] as number)).map((p) => [p, hurt[p]])) as LiveGear['injuries'];
  const some = !!Object.keys(injuries!).length;
  if (!Object.keys(slots).length && !some) return undefined;
  return {
    slots,
    ...(['head', 'belt', 'hand'].includes(g.helmetAt as string) ? { helmetAt: g.helmetAt as LiveGear['helmetAt'] } : {}),
    ...(g.hand === null || (typeof g.hand === 'string' && g.hand in slots) ? { hand: g.hand as LiveGear['hand'] } : {}),
    ...(some ? { injuries } : {}),
    ...(g.body === 'm' || g.body === 'f' ? { body: g.body } : {}),
  };
}
const shipKey = (v: unknown, key: KeyOf): string | null => (typeof v === 'string' && v ? key.person(`ship ${v}`) : null);
function cleanLeftShip(raw: unknown, key: KeyOf): Obj {
  const s = obj(raw);
  return { ...pick(s, { name: text, className: text, hull: number, shields: number, leftAt: time, lost: flag }), faces: Array.isArray(s.faces) ? s.faces.slice(0, 8).map((f) => number(f) ?? 0) : [], shipKey: shipKey(s.shipKey, key), place: cleanPlace(s.place) };
}
/** The live board of an org or of the party. */
/** `nameOf`: a class in the game's words, for the gear people share. */
export function cleanBoard(body: unknown, key: KeyOf, party = false, nameOf?: (cls: string) => string): Obj {
  const b = obj(body);
  const worn = new Set(list(b.players, 200).flatMap((p) => Object.values(cleanGear(p.gear)?.slots ?? {})));
  return {
    generatedAt: time(b.generatedAt) ?? '',
    players: list(b.players, 200).filter((p) => typeof p.userId === 'string').map((p) => ({
      userId: key.person(p.userId), username: name(p.username, 'Member'), clientId: '', capturedAt: time(p.capturedAt) ?? '', receivedAt: time(p.receivedAt) ?? '',
      fps: number(p.fps) ?? 0, channel: words(p.channel, 12), snapshot: cleanSnapshot(p.snapshot, key), shipKey: shipKey(p.shipKey, key),
      ...(cleanGear(p.gear) ? { gear: cleanGear(p.gear) } : {}),
      ...(p.lastShip ? { lastShip: cleanLeftShip(p.lastShip, key) } : {}),
      ...(p.contract && text(obj(p.contract).name) ? { contract: pick(p.contract, { name: text, organization: text, objective: (v) => text(v, 300) }) } : {}),
      ...(party ? { you: p.you === true, position: cleanPosition(p.position) } : {}),
    })),
    ...(nameOf && worn.size ? { names: Object.fromEntries([...worn].map((cls) => [cls, words(nameOf(cls))])) } : {}),
    timeline: cleanEvents(b.timeline, key),
    ...(party ? {} : { alerts: cleanEvents(b.alerts, key) }),
  };
}

/**
 * Everybody who shares their place with this player: each person once, and why (`via`: 'party' or the tag of an org).
 * The map's list has ids of its own, so these keys are not those of a board.
 */
export const cleanPeople = (body: unknown, key: KeyOf): Obj => ({
  generatedAt: time(obj(body).generatedAt) ?? '',
  people: list(obj(body).people, 500).filter((p) => typeof p.id === 'string' && p.guest !== true).map((p) => cleanPerson(p, key)),
});
const cleanPerson = (p: Obj, key: KeyOf): Obj => ({
  id: key.person(`map ${p.id}`), name: name(p.name, 'Member'), you: p.you === true,
  via: Array.isArray(p.via) ? p.via.filter((v) => typeof v === 'string' && TAG.test(v) && !['you', 'admin', 'guest'].includes(v)).slice(0, 50) : [],
  position: cleanPosition(p.position),
  ...(p.live ? { live: pick(p.live, { status: text, ship: text }) } : {}),
});

/**
 * The admin list, for `ask everyone` alone: everybody playing now, field by field as above, so a place and never where
 * exactly. `via` is empty for somebody who shares nothing with this player, `position` is null while no place is known,
 * `guest`: an app that is not signed in. `total` may be more than are listed.
 */
export const cleanEveryone = (body: unknown, key: KeyOf): Obj => ({
  generatedAt: time(obj(body).generatedAt) ?? '',
  total: number(obj(body).total) ?? 0,
  people: list(obj(body).people, 500).filter((p) => typeof p.id === 'string').map((p) => ({
    ...cleanPerson(p, key), ...(p.position ? {} : { position: null }), ...(p.guest === true ? { guest: true } : {}),
    signal: ['live', 'late', 'lost'].includes(p.signal) ? p.signal : 'none',
  })),
});

export const cleanCams = (body: unknown, key: KeyOf): Obj => ({
  frames: list(obj(body).frames, 100).filter((f) => typeof f.userId === 'string' && time(f.at)).map((f) => ({ userId: key.person(f.userId), username: name(f.username, 'Member'), at: f.at, ageMs: number(f.ageMs) ?? 0 })),
});

// --- the figures ---------------------------------------------------------------------------------------

export type CleanKit = KitView & { injuries: Injuries };
/** The answer to `ask figure`. `set` names the models (`ask gear`, one file each) and is empty while 3D is off. */
export type CleanFigure = {
  rev: string;
  /** 3D is on in the app. */
  on: boolean;
  body: GearBody;
  /** The armour's own colours instead of the theme's. */
  real: boolean;
  kit: CleanKit;
  set: GearSet;
  /** `class.body` of what is worn and still to be built. */
  waits: string[];
};

const isClass = (v: string): boolean => /^[a-z0-9_-]{2,100}$/i.test(v) && !/\d{5,}/.test(v);
const PARTS = ['head', 'torso', 'armL', 'armR', 'legL', 'legR'] as const;
/** What is worn by class and name, and the hurt limbs; never the entity ids, nor when the log said it. */
export function cleanKit(raw: KitView & { injuries?: Injuries }): CleanKit {
  const slots: KitView['slots'] = {};
  for (const slot of KIT_SLOTS) {
    const item = raw.slots[slot];
    if (item === null) slots[slot] = null;
    else if (item && isClass(item.cls)) slots[slot] = { cls: item.cls, name: text(item.name) ?? '', lost: item.lost === true };
  }
  const injuries: Injuries = {};
  for (const p of PARTS) {
    const hurt = raw.injuries?.[p];
    const at = time(hurt?.at);
    if (hurt && at && [1, 2, 3].includes(hurt.tier)) injuries[p] = { tier: hurt.tier, at };
  }
  return {
    slots, injuries, lost: raw.lost === true, fullAt: null,
    helmetAt: raw.helmetAt === 'belt' || raw.helmetAt === 'hand' ? raw.helmetAt : 'head',
    handFrom: KIT_SLOTS.includes(raw.handFrom as KitSlot) ? raw.handFrom : null,
  };
}
