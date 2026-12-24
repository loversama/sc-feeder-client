<script setup lang="ts">
/**
 * The body cam wall with invented people, to look at without the game: `npx vite --config scripts/cams-preview/vite.config.ts`.
 *   ?state=fight|damage|landing|ground|cruise|jump&open=Halden&n=7&set=trouble&kind=party
 *   &frame=none (without the app around it)&src=http://127.0.0.1:5390 (cam pictures from there)
 */
import { computed, onMounted, ref, shallowReactive, provide } from 'vue';
import { provideTelemetry } from '../../src/telemetry/useTelemetry';
import CamsWall from '../../src/telemetry/cams/CamsWall.vue';
import { PLACES } from '../../src/telemetry/cams/place';
import type { Cam } from '../../src/telemetry/cams/rules/cams';
import { provideWallClock } from '../../src/telemetry/cams/rules/clock';
import { fromRoster, fromRow, rowFromRoster, type Roster } from '../../src/telemetry/cams/rules/room';
import { tilesOf, type Mate } from '../../src/telemetry/cams/rules/tiles';
import type { Doing, Trip } from '../../src/telemetry/cams/rules/ship-trip';
import { doings } from '../../src/telemetry/cams/rules/doing';
import { buildRow, IC, type BoardEvent, type Obj } from '../../shared/telemetry/live-model';

provideWallClock();
// the opened view draws people from the page's gear source
provideTelemetry(ref(true));
const q = Object.fromEntries(new URLSearchParams(location.search)) as Record<string, string>;
const src = q.src ?? 'http://127.0.0.1:5390';
const now = Date.now();
const actor = (hp: number, bpm: number, o: Obj = {}): Obj => ({ vitals: { health: { current: hp, max: 100 }, oxygen: { current: o.o2 ?? 0.97, max: 1 }, hunger: { current: o.food ?? 78, max: 100 }, thirst: { current: o.water ?? 71, max: 100 }, body_temperature: { current: 36.6, max: 100 }, heart_rate: bpm, gravity: 0.98, pressure: 1 }, state: { locomotion: `ACTOR_LOCOMOTION_STATE_${o.role ? 'SEATED' : 'ON_FOOT'}`, ...(o.role ? { crew_role: `ACTOR_CREW_ROLE_${o.role}` } : {}) }, environment: { external_temperature: -18.4, breathable_atmosphere: false } });
const lamps = (o: Obj = {}) => Object.fromEntries(['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].map((k) => [k, `ANNUNCIATOR_STATE_${o[k] ?? 'NOMINAL'}`]));
const vessel = (cls: string, o: Obj): Obj => ({ state: { name: `${cls}_1`, class_name: cls, type: 'VEHICLE_TYPE_SPACESHIP', health: o.hull, master_mode: { mode: `VEHICLE_MASTER_MODE_${o.mode ?? 'SCM'}` }, shields: { level: o.faces.reduce((a: number, b: number) => a + b, 0) / o.faces.length, faces: o.faces }, annunciators: lamps(o.ann), power: Object.fromEntries(['powerplants', 'engines', 'weapons', 'shield_generators', 'coolers', 'life_support', 'sensors'].map((k) => [k, k !== o.off])), flight: { state: { gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${o.gear ?? 'RETRACTED'}`, is_landed: !!o.landed }, instruments: { speed: o.speed, radar_altitude: o.alt, heading: o.hdg, g_meter: { current: o.g ?? 1.2 }, vertical_speed_indicator: o.climb ?? 0, hydrogen_fuel: o.h2 ?? 0.86, quantum_fuel: o.qt ?? 0.64, boost: { reserves: o.boost ?? 0.64 } } } } });
const guns = { weapons: [...Array(4)].map(() => ({ name: 'KLWE_LaserRepeater_S5_877609015626', is_powered: true, ready_to_fire: true })).concat([...Array(2)].map(() => ({ name: 'BEHR_LaserCannon_S4_877609015581', is_powered: true, ready_to_fire: false }))), countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 25 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 10 }] };
/** ?state= shows the same ship doing something else. */
const STATE: Record<string, Obj> = {
  fight: { hull: 0.71, faces: [0.9, 0.38, 0, 0.82], speed: 214, alt: 5184, g: 4.1, climb: 12, ann: { shld: 'MAJOR', hit: 'MAJOR' } },
  damage: { hull: 0.24, faces: [0.6, 0.41, 0, 0.23], speed: 162, alt: 2380, climb: -4, h2: 0.41, off: 'coolers', ann: { shld: 'MAJOR' } },
  landing: { hull: 0.93, faces: [1, 1, 1, 1], speed: 21, alt: 84, climb: -6, gear: 'DEPLOYED' },
  ground: { hull: 0.93, faces: [1, 1, 1, 1], speed: 0, alt: 0, h2: 0.78, qt: 0.18, gear: 'DEPLOYED', landed: true },
  cruise: { hull: 1, faces: [1, 1, 1, 1], speed: 612, alt: 18400, climb: 34, mode: 'NAVIGATION' },
  jump: { hull: 1, faces: [0, 0, 0, 0], speed: 0, alt: 4e12, mode: 'NAVIGATION' },
};
const state = q.state ?? 'fight';
const andro = vessel('DRAK_Corsair', { hdg: 72, h2: 0.62, ...STATE[state] });
const titan = vessel('AEGS_Avenger_Titan', { hull: 1, faces: [1], speed: 0, alt: 4e12, hdg: 318, mode: 'NAVIGATION', h2: 0.91 });
const ALL: { n: string; cam?: string; a: Obj; v?: Obj; ship?: string }[] = [
  { n: 'Halden', cam: 'cockpit', a: actor(100, 118, { role: 'PILOT' }), v: andro, ship: 'A' }, { n: 'Marrow', cam: 'turret', a: actor(92, 124, { role: 'GUNNER' }), v: andro, ship: 'A' }, { n: 'Tansy Ode', a: actor(100, 88, { role: 'ENGINEER' }), v: andro, ship: 'A' },
  { n: 'Quillon', cam: 'surface', a: actor(44, 152, { water: 28 }) }, { n: 'Osk Veyra', cam: 'eva', a: actor(100, 76, { role: 'PILOT' }), v: titan, ship: 'B' }, { n: 'Brack', cam: 'corridor', a: actor(96, 104) }, { n: 'Corvane', a: actor(100, 72, { food: 61 }) },
];
const ev = (who: string): BoardEvent[] => ([[8, 'shields_down', 'Rear shield down', 'alert'], [21, 'annunciator_warning', 'Power warning', 'warn'], [47, 'vehicle_damaged', 'Hull 71%', 'warn'], [130, 'master_mode_changed', 'Master mode SCM', 'info'], [415, 'took_off', 'Took off', 'info'], [431, 'landing_gear', 'Landing gear retracted', 'info'], [470, 'vehicle_entered', 'Boarded Corsair', 'info']] as const).map(([s, type, summary, severity], i) => ({ id: `${i}`, type, at: new Date(now - s * 1000).toISOString(), severity, summary, userId: who }));
const evFoot: BoardEvent[] = ([[14, 'low_health', 'Health 44%', 'alert'], [95, 'atmosphere_changed', 'No air outside', 'warn'], [260, 'vehicle_exited', 'Left Cutlass Black', 'info'], [274, 'landed', 'Landed', 'info'], [290, 'landing_gear', 'Landing gear down', 'info'], [655, 'quantum_arrived', 'Arrived at Daymar', 'info'], [790, 'quantum_jump', 'Jump to Daymar', 'info'], [1210, 'vehicle_entered', 'Boarded Cutlass Black', 'info']] as const).map(([s, type, summary, severity], i) => ({ id: `f${i}`, type, at: new Date(now - s * 1000).toISOString(), severity, summary, userId: 'Quillon' }));
const cams = shallowReactive(new Map<string, Cam>());
/** `held=1`: the pictures have just gone, their boxes stay. */
const places = shallowReactive(new Map<string, 'picture' | 'held'>());
provide(PLACES, places);
onMounted(async () => {
  const m = new Map<string, Cam>();
  if (q.cams !== '0') for (const [i, p] of ALL.entries()) if (p.cam) m.set(p.n, { kind: i === 5 ? 'still' : 'live', at: Date.now() - (i === 5 ? 6000 : 0), blob: await (await fetch(`${src}/cams/${p.cam}/12.jpg`)).blob(), seq: i + 1 });
  // A few pictures each: the first ones after a gap tear.
  for (let k = 0; k < 4; k++) {
    for (const [id, c] of m) cams.set(id, { ...c, seq: c.seq + k * 100 });
    await new Promise((r) => setTimeout(r, 350));
  }
  if (q.held) for (const id of m.keys()) (places.set(id, 'held'), cams.delete(id));
});
const EXTRA = ['Dunmore', 'Nine Pell', 'Sablet', 'Ferro Lyle', 'Junebug', 'Vesk', 'Orla Finch', 'Tam Rook', 'Commander_Longname_Of_The_Verse', 'Ilse', 'Pike', 'Renn'];
const n = Math.max(1, Math.min(19, Number(q.n ?? 7)));
for (const [i, name] of EXTRA.slice(0, Math.max(0, n - ALL.length)).entries()) ALL.push({ n: name, a: actor(100 - i * 3, 66 + i * 5) });
ALL.splice(n);
/** ?only=Quillon,Brack shows just these. */
const stamp = (n: string) => (q.lost && n === who ? now - 5 * 60_000 : now);
if (q.only) ALL.splice(0, ALL.length, ...q.only.split(',').flatMap((k) => ALL.find((p) => p.n === k) ?? []));
const TROUBLE: Record<string, Partial<Mate['row']>> = q.set === 'trouble' ? { Brack: { condition: 'dead' }, Marrow: { condition: 'downed' }, Corvane: { condition: 'downed' } } : {};
const keys = Object.fromEntries(ALL.map((p) => [p.n, p.ship ?? null]));
/** What a party is told today: the basics. */
const roster: Roster = { id: 'p', members: ALL.map((p) => ({ userId: p.n, name: p.n, status: p.v ? 'ship' : 'foot', health: p.a.vitals.health.current, o2: Math.round(p.a.vitals.oxygen.current * 100), shipKey: p.ship ?? null, heartRate: p.a.vitals.heart_rate, water: p.a.vitals.thirst.current, food: p.a.vitals.hunger.current, ...(p.v ? { crewRole: String(p.a.state.crew_role).replace('ACTOR_CREW_ROLE_', '') } : {}) })), ships: [{ key: 'A', className: 'DRAK_Corsair', name: '', hull: 71, shields: 53 }, { key: 'B', className: 'AEGS_Avenger_Titan', name: '', hull: 100, shields: 100 }] };
// ?case data: gear=0..3 guns (none without it), vitals=part|none, env=1, lost=1, hurt=1, crew=n, contract=1, events=n
const GUNS: Record<string, string> = { primary1: 'behr_rifle_ballistic_01', primary2: 'behr_rifle_ballistic_01', sidearm: 'klwe_pistol_energy_01' };
const worn = (guns: number) => ({
  slots: { helmet: 'cds_combat_medium_helmet_01_02_01', core: 'cds_combat_medium_core_01_02_01', arms: 'ccc_medium_armor_arms_01_01_shrike', legs: 'ccc_medium_armor_legs_01_01_shrike', undersuit: 'cds_undersuit_01_02_02', backpack: 'cds_combat_medium_backpack_02_01_01', ...Object.fromEntries(Object.entries(GUNS).slice(0, guns)) },
  ...(q.hurt ? { injuries: { armL: 2, legR: 1 } } : {}),
});
const who = q.open ?? '';
if (q.crew) {
  ALL.splice(0, ALL.length, ...Array.from({ length: Number(q.crew) }, (_, i) => ({ n: ['Halden', 'Marrow', 'Tansy Ode', ...EXTRA][i], cam: i < 2 ? ['cockpit', 'turret'][i] : undefined, a: actor(100 - i * 4, 80 + i * 3, { role: i ? 'GUNNER' : 'PILOT' }), v: andro, ship: 'A' })));
  for (const p of ALL) keys[p.n] = 'A';
}
for (const p of ALL.filter((x) => x.n === who)) {
  p.a = JSON.parse(JSON.stringify(p.a));
  if (q.vitals === 'none') delete p.a.vitals;
  if (q.vitals === 'part') p.a.vitals = { health: p.a.vitals.health };
  if (q.env) p.a.environment = { external_temperature: -14.5, breathable_atmosphere: false, ambient_radiation_rate: 0.4 };
}
const mates: Mate[] = ALL.map((p) => {
  if (q.kind === 'party') {
    const m = roster.members.find((x) => x.userId === p.n)!;
    return { row: rowFromRoster(roster, m, now), person: fromRoster({ ...roster, members: [m] }, false)[0] };
  }
  const row = { ...buildRow({ userId: p.n, username: p.n, clientId: '', snapshot: { actor: p.a, ...(p.v ? { vehicle: p.v, weapons: guns } : {}) }, capturedAt: new Date(stamp(p.n)).toISOString(), receivedAt: new Date(stamp(p.n)).toISOString() }, { now, events: [] }), ...TROUBLE[p.n] };
  const gear = q.gear !== undefined && (p.n === who || !who) ? { gear: worn(Number(q.gear)) } : {};
  return { row, person: fromRow(row, (q.set === 'trouble' && p.n === 'Dunmore') || (!!q.lost && p.n === who)), extra: gear };
});
const tiles = tilesOf(mates, keys);
const titanTile = tiles.find((t) => t.ship?.className === 'AEGS_Avenger_Titan');
const corsair = tiles.find((t) => t.ship?.className === 'DRAK_Corsair');
const trip: Trip = { stage: 'travelling', to: 'Hurston', eta: 80, progress: 0.64, speed: 0.7 * 299_792_458 };
const wave = (n: number, f: (i: number) => number) => Array.from({ length: n }, (_, i) => f(i));
const speeds = new Map(tiles.filter((t) => t.ship).map((t) => [t.id, wave(120, (i) => [now / 1000 - 120 + i, 200 + 60 * Math.sin(i / 13) + 25 * Math.sin(i / 4)] as [number, number])]));
const trend = { speed: wave(120, (i) => 560 + 50 * Math.sin(i / 14)), shields: wave(120, (i) => (i < 45 ? 100 : i < 62 ? 100 - (i - 45) * 3.6 : i < 72 ? 39 : i < 84 ? 39 + (i - 72) * 3.4 : 80 - (i - 84) * 0.75)), altitude: wave(60, (i) => 84 + (60 - i) ** 1.6) };
const trips = new Map<string, Trip>([...(titanTile ? [[titanTile.id, trip] as const] : []), ...(corsair && state === 'jump' ? [[corsair.id, trip] as const] : [])]);
const rules = doings();
const doing = new Map<string, Doing>();
// Two looks: the first with shields up, so that a side at zero counts as shot down.
for (const t of tiles) if (t.ship) {
  rules.step(t.id, { ...t.ship, shields: 100, faces: t.ship.faces.map(() => 1) }, null, 0);
  for (const at of [500, 4000]) doing.set(t.id, rules.step(t.id, t.ship, trips.get(t.id) ?? null, at));
}
const MANY = Array.from({ length: 12 }, (_, i) => ({ ...evFoot[i % evFoot.length], at: now - i * 40_000, id: `m${i}` }));
const detail = computed(() => ({ events: q.events !== undefined ? MANY.slice(0, Number(q.events)) : q.open === 'Halden' ? ev('Halden').slice(state === 'fight' || state === 'damage' ? 0 : 3) : evFoot, ...(q.contract ? { contract: { name: 'Claim the derelict', objective: 'Reach the wreck at Daymar and recover the flight recorder', organization: 'Test Salvage' } } : {}), trend: q.kind === 'party' ? null : trend, spot: { here: 'Daymar', system: 'Crusader' } }));
const app = q.frame !== 'none';
const notes = new Map(mates.map((m, i) => [m.row.id, { place: 'Daymar', events: [['Health 44%', 'Health', 'alert'], ['No air outside', 'Atmo', 'warn'], ['Left Cutlass Black', 'Left ship', 'info'], ['Landed', 'Landed', 'info'], ['Landing gear down', 'Gear', 'info'], ['Arrived at Daymar', 'Quantum', 'info']].slice(i % 3).map(([text, tag, severity], k) => ({ key: `${k}`, text, tag, severity, at: new Date(now - (14 + i * 40 + k * 90) * 1000).toISOString() })) }]));
/** The tabs of the app's Telemetry page. */
const TABS = [['Auto', IC.auto], ['Pilot', IC.ship], ['Crew', IC.user], ['On foot', IC.pulse], ['Minimal', IC.target], ['Log', IC.list], ['Org', 'M12 3l7.5 3v5.500c0 4.500-3 7.800-7.500 9.500-4.500-1.700-7.500-5-7.500-9.500V6zM8.500 13l3.500-3 3.500 3M8.500 16l3.500-3 3.500 3'], ['Party', 'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 19.500c0-3 2.900-5 6.500-5s6.500 2 6.500 5M16 4.800a3.500 3.500 0 0 1 0 6.500M17.500 14.800c2.400.5 4 2.300 4 4.700'], ['Cams', 'M3 7h12v10H3zM15 11l6-3v8l-6-3z']];
</script>

<template>
  <div class="tl host" :class="{ app }">
    <aside v-if="app" class="rail"><button v-for="[l, d] in TABS" :key="l" type="button" :class="{ on: l === 'Cams' }"><svg viewBox="0 0 24 24"><path :d="d" /></svg>{{ l }}</button></aside>
    <CamsWall :tiles="tiles" :cams="cams" :trips="trips" :speeds="speeds" :doing="doing" :notes="notes" :detail="detail" :picked="q.open" :tabs="[{ key: 'party', label: 'Party' }, { key: 'org:NWATCH', label: 'NWATCH' }, { key: 'org:TEST', label: 'TEST' }]" :tab="q.kind === 'party' ? 'party' : 'org:NWATCH'" live offered />
  </div>
</template>

<style scoped>
.host { height: 100dvh; display: flex; background: var(--tl-bg); } .host > :last-child { min-width: 0; }
.rail { flex: none; width: 62px; margin: 8px 0 8px 8px; display: flex; flex-direction: column; gap: 2px; padding: 4px; background: var(--tl-panel); border: 1px solid var(--tl-line); font-family: inherit; }
.rail button { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 9px 2px 7px; border: 0; background: none; font-size: 11px; font-weight: 600; color: var(--tl-dim); } .rail svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; stroke-linecap: round; stroke-linejoin: round; } .rail .on { color: #0b0b0e; background: var(--tl-acc); }
@media (max-width: 767px) { .rail { display: none; } }
</style>
