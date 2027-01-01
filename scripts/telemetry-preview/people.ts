/**
 * Made-up people for the Org and Party wall: &set=p1|p1s|p3|p5|p8|one|two|o6|o30 (with &view=org|party&rich=1).
 * test/panels/people.cjs measures the pages with them.
 */
import type { LiveGear } from '../../shared/telemetry/live-gear';

export type Member = {
  /** In the orgs only, not in the party. */
  noParty?: boolean;
  name: string; ship?: string; key?: string; role?: string; seat?: string; hp?: number | null; o2?: number; bpm?: number; water?: number | null; food?: number | null; hull?: number; faces?: number[];
  state?: 'downed' | 'dead'; late?: number; orgs?: number[]; cam?: boolean; gear?: LiveGear; left?: string; place?: string; jump?: string; said?: string; job?: string; silent?: boolean;
  /** The whole vehicle of the reading, instead of the preview's own. */
  vehicle?: Record<string, unknown>;
  events?: string[];
};

type Ship = { cls: string; hull: number; faces: number[]; speed?: number; alt?: number; climb?: number; g?: number; hdg?: number; nav?: boolean; h2?: number; qt?: number; landed?: boolean; gear?: boolean };
const SHIPS: Record<string, Ship> = {
  corsair: { cls: 'DRAK_Corsair', hull: 0.71, faces: [0.9, 0.38, 0, 0.82], speed: 214, alt: 5184, g: 4.1, climb: 12, h2: 0.62 },
  // in NAV mode and in a jump shields are always down
  andro: { cls: 'RSI_Constellation_Andromeda', hull: 1, faces: [0, 0, 0, 0], speed: 612, alt: 18400, climb: 34, nav: true, hdg: 318 },
  titan: { cls: 'AEGS_Avenger_Titan', hull: 1, faces: [0], speed: 0, nav: true, h2: 0.91, hdg: 200 },
  gladius: { cls: 'AEGS_Gladius', hull: 0.93, faces: [0.88], speed: 184, alt: 2310, g: 2.2, climb: 6, hdg: 41 },
  cutter: { cls: 'DRAK_Cutter', hull: 1, faces: [1], speed: 21, alt: 84, climb: -6, gear: true, hdg: 128 },
  freel: { cls: 'MISC_Freelancer', hull: 0.84, faces: [1, 0.9, 1, 1], speed: 331, alt: 9200, hdg: 256 },
  prosp: { cls: 'MISC_Prospector', hull: 1, faces: [1], speed: 0, landed: true, gear: true, alt: 0, hdg: 90 },
  hornet: { cls: 'ANVL_Hornet_F7C', hull: 0.52, faces: [0.4, 0.2], speed: 402, alt: 1240, hdg: 12 },
  carrack: { cls: 'ANVL_Carrack', hull: 1, faces: [1, 1, 1, 1], speed: 96, alt: 31000, hdg: 170 },
};
const vehicle = (s: Ship) => ({
  state: {
    name: s.cls, class_name: s.cls, type: 'VEHICLE_TYPE_SPACESHIP', health: s.hull, master_mode: { mode: `VEHICLE_MASTER_MODE_${s.nav ? 'NAVIGATION' : 'SCM'}` },
    shields: { level: s.faces.reduce((a, b) => a + b, 0) / s.faces.length, faces: s.faces },
    annunciators: Object.fromEntries(['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].map((k) => [k, 'ANNUNCIATOR_STATE_NOMINAL'])),
    flight: {
      state: { gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${s.gear ? 'DEPLOYED' : 'RETRACTED'}`, is_landed: !!s.landed },
      instruments: { speed: s.speed ?? 0, radar_altitude: s.alt ?? 4e12, heading: s.hdg ?? 72, g_meter: { current: s.g ?? 1.2 }, vertical_speed_indicator: s.climb ?? 0, hydrogen_fuel: s.h2 ?? 0.86, quantum_fuel: s.qt ?? 0.64, boost: { reserves: 0.64 } },
    },
  },
});
export const SHIP_GUNS = {
  weapons: [...Array(4)].map(() => ({ name: 'KLWE_LaserRepeater_S5_100000000001', is_powered: true, ready_to_fire: true })).concat([...Array(2)].map(() => ({ name: 'BEHR_LaserCannon_S4_100000000002', is_powered: true, ready_to_fire: false }))),
  countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 25 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 10 }],
};

const set = (s: string) => ({ helmet: `${s}_helmet_01_01_01`, core: `${s}_core_01_01_01`, arms: `${s}_arms_01_01_01`, legs: `${s}_legs_01_01_01`, undersuit: 'cds_undersuit_01_02_02' });
const A = { helmet: 'cds_combat_medium_helmet_01_02_01', core: 'cds_combat_medium_core_01_02_01', arms: 'ccc_medium_armor_arms_01_01_shrike', legs: 'ccc_medium_armor_legs_01_01_shrike', undersuit: 'cds_undersuit_01_02_02', backpack: 'cds_combat_medium_backpack_02_01_01' };
const B = set('kap_combat_heavy'), C = set('cds_armor_light'), D = set('basl_combat_heavy');
const P4 = 'behr_rifle_ballistic_01', PIS = 'klwe_pistol_energy_01', S71 = 'gmni_rifle_ballistic_01', ARC = 'klwe_sniper_energy_01';
const gear = (slots: Record<string, string>): LiveGear => ({ slots });
const EVENTS = ['Health 44%', 'No air outside', 'Left Cutlass Black', 'Landed', 'Landing gear down', 'Arrived at Daymar', 'Entered armistice zone'];

const foot = (name: string, o: Partial<Member> = {}): Member => ({ name, hp: 100, bpm: 88, o2: 97, water: 71, food: 78, orgs: [0], events: EVENTS.slice(2), ...o });
const crew = (name: string, ship: string, key: string, role: string, o: Partial<Member> = {}): Member => ({
  name, ship: SHIPS[ship].cls, key, role, seat: role === 'PILOT' ? `${SHIPS[ship].cls}_Pilot_Seat_100000000003` : `${SHIPS[ship].cls}_${role}_Seat_100000000004`, hp: 100, bpm: 90, o2: 97, water: 71, food: 78, orgs: [0],
  hull: SHIPS[ship].hull, faces: SHIPS[ship].faces, vehicle: vehicle(SHIPS[ship]), place: 'Daymar', events: EVENTS.slice(3), ...o,
});

const HALDEN = crew('Halden', 'corsair', 'A', 'PILOT', { cam: true, bpm: 118 });
const QUILLON = foot('Quillon', { cam: true, hp: 44, bpm: 152, water: 28, gear: gear({ ...A, primary1: P4, primary2: S71, sidearm: PIS }), left: 'Cutlass Black', place: 'Daymar', events: EVENTS });
const VEYRA = crew('Osk Veyra', 'titan', 'B', 'PILOT', { bpm: 76, place: 'Crusader', jump: 'Hurston' });
const BRACK = foot('Brack', { gear: gear({ ...B, primary1: S71, sidearm: PIS }), bpm: 104, hp: 96, place: 'Port Olisar' });
const CORVANE = crew('Corvane', 'gladius', 'C', 'PILOT', { cam: true, bpm: 92, place: 'Yela' });
const DUNMORE = foot('Dunmore', { late: 240_000 - 180_000 + 1, gear: gear({ ...C, sidearm: PIS }), place: 'Lorville' });
const TANSY = foot('Tansy Ode', { cam: true, gear: gear({ ...D, primary1: ARC, primary2: P4, sidearm: PIS }), bpm: 97, place: 'Grim HEX', job: 'Claim the derelict' });
const SYULEN = crew('Syulen', 'cutter', 'D', 'PILOT', { bpm: 81, hp: 88, food: 55, place: 'Lyria' });

const ONE = [crew('Halden', 'corsair', 'A', 'PILOT', { cam: true, bpm: 118 }), crew('Marrow', 'corsair', 'A', 'GUNNER', { cam: true, hp: 72, bpm: 131 }), crew('Tansy Ode', 'corsair', 'A', 'ENGINEER', { cam: true }), crew('Brack', 'corsair', 'A', 'TURRET', { bpm: 104, water: 24 })];
const TWO = [...ONE.slice(0, 3), crew('Osk Veyra', 'andro', 'B', 'PILOT', { bpm: 76, place: 'Crusader' }), crew('Corvane', 'andro', 'B', 'COPILOT', { cam: true, bpm: 92 }), crew('Dunmore', 'andro', 'B', 'TURRET', { bpm: 84, hp: 96 })];
const MORE = ['Tam Rook', 'Hobb', 'Wray', 'Cinder Moss', 'Teague', 'Lark', 'Bexley', 'Orrin', 'Fennick', 'Sorrel'];
const ORG30: Member[] = [
  ...ONE, crew('Osk Veyra', 'andro', 'B', 'PILOT', { bpm: 76 }), crew('Corvane', 'andro', 'B', 'COPILOT', { bpm: 92 }), QUILLON, DUNMORE, SYULEN,
  crew('Ilse', 'freel', 'E', 'PILOT'), crew('Pike', 'freel', 'E', 'TURRET', { bpm: 96 }), crew('Renn', 'freel', 'E', 'TURRET', { hp: 88 }), crew('Vesk', 'prosp', 'F', 'PILOT', { bpm: 71 }), crew('Junebug', 'hornet', 'G', 'PILOT', { bpm: 139 }),
  ...['Sablet', 'Nine Pell', 'Ferro Lyle', 'Orla Finch'].map((n, i) => crew(n, 'carrack', 'H', ['PILOT', 'COPILOT', 'ENGINEER', 'TURRET'][i], { bpm: 74 + i * 6 })),
  ...MORE.map((n, i) => foot(n, { bpm: 70 + ((i * 17) % 50), hp: i === 4 ? 61 : 100 - i, gear: gear([A, B, C, D][i % 4]), place: ['Lorville', 'Area18', 'Daymar', 'Grim HEX'][i % 4] })),
  foot('Kestrel', { hp: 0, bpm: 41, state: 'downed', gear: gear(A), place: 'Daymar' }), foot('Moss Alder', { place: 'Orison', gear: gear(C) }),
];

/** One to three people, for test/panels/few.cjs: ship, on foot, cameras or none, little shared, a jump, two aboard. */
const NOCAM = (m: Member): Member => ({ ...m, cam: false });
const SET_DOWN = (landed: boolean) => {
  const v = vehicle({ cls: 'DRAK_Corsair', hull: 0.71, faces: [0.9, 0.38, 0, 0.82], speed: landed ? 0 : 14, alt: landed ? 0 : 46, climb: landed ? 0 : -3, gear: true, landed, h2: 0.62, qt: 0.64 });
  return v;
};
const LITTLE: Member = { name: 'Orrin', hp: 100, o2: 97, bpm: 72, water: 71, food: 78, orgs: [0], cam: false, events: [] };
/** Shares health and oxygen, nothing else of the body. */
const BODY: Partial<Member> = { water: null, food: null, bpm: 0 };

/** Hurt everywhere: the worst the gear lists have to hold. */
const HURT = (m: Member): Member => ({ ...m, gear: { ...m.gear!, injuries: { head: 1, torso: 2, armL: 1, armR: 3, legL: 2, legR: 1 } } });
const FEW: Record<string, Member[]> = {
  // nobody with a camera (the usual party): two aboard, little shared, and the Org tab (an `o` set is an org)
  f2c: [NOCAM(ONE[0]), NOCAM(ONE[1])], f2h: [{ ...NOCAM(HALDEN), ...BODY }, { ...NOCAM(BRACK), ...BODY, gear: undefined, events: [] }],
  o2n: [NOCAM(CORVANE), { ...LITTLE, ...BODY }],
  f1s: [HALDEN], f1f: [QUILLON], f1n: [NOCAM(SYULEN)], f1c: [ONE[0], ONE[1]],
  f2: [HALDEN, QUILLON], f2n: [NOCAM(HALDEN), BRACK], f2s: [HALDEN, CORVANE], f2l: [HALDEN, LITTLE],
  // on the ground, and coming in with the gear out
  f1p: [{ ...HALDEN, vehicle: SET_DOWN(true) }], f1g: [{ ...HALDEN, vehicle: SET_DOWN(false) }],
  // all on foot; and one still aboard the set-down ship with somebody standing beside it
  f2o: [QUILLON, BRACK], f3o: [QUILLON, BRACK, DUNMORE], f1b: [{ ...HALDEN, vehicle: SET_DOWN(true) }, { ...TANSY, ship: HALDEN.ship, key: HALDEN.key, hull: HALDEN.hull, faces: HALDEN.faces, vehicle: SET_DOWN(true) }],
  f3: [HALDEN, QUILLON, VEYRA], f3n: [SYULEN, BRACK, DUNMORE], f3l: [CORVANE, LITTLE, VEYRA], f3c: [ONE[0], ONE[1], QUILLON], f1j: [VEYRA], f4: [HALDEN, QUILLON, VEYRA, BRACK], f1i: [HURT(QUILLON)], f4i: [HALDEN, HURT(QUILLON), VEYRA, HURT(BRACK)],
};

/** Body cams with a party and two orgs: one in both, one only in the party, two only in orgs, two in one ship. */
const MIXED: Member[] = [HALDEN, { ...ONE[1], orgs: [1] }, { ...QUILLON, orgs: [] }, { ...VEYRA, cam: true, noParty: true, orgs: [1] }, { ...CORVANE, noParty: true, orgs: [0, 1] }];

export const SETS: Record<string, Member[]> = {
  d: MIXED,
  ...FEW,
  p1: [QUILLON], p1s: [HALDEN], p3: [HALDEN, QUILLON, VEYRA], p5: [HALDEN, QUILLON, VEYRA, BRACK, DUNMORE], p8: [HALDEN, QUILLON, VEYRA, BRACK, CORVANE, TANSY, SYULEN, DUNMORE],
  one: ONE, two: TWO, o6: [...ONE.slice(0, 2), QUILLON, VEYRA, BRACK, CORVANE], o30: ORG30,
};
