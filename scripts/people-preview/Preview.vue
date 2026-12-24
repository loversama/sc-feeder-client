<script setup lang="ts">
/**
 * PersonPanel and ShipPanel in boxes of fixed sizes, with invented people: what test/panels/people.cjs measures.
 *   ?boxes=228x540,587x312 &cases=ship,shipcam,foot,footcam,nothing,lost,jump,land,crew4,crew8 &strip=1 (the Cams page)
 */
import { onMounted, provide, ref, shallowReactive } from 'vue';
import { provideTelemetry } from '../../src/telemetry/useTelemetry';
import PersonPanel from '../../src/telemetry/people/PersonPanel.vue';
import ShipPanel from '../../src/telemetry/people/ShipPanel.vue';
import { PLACES } from '../../src/telemetry/cams/place';
import type { Cam } from '../../src/telemetry/cams/rules/cams';
import { provideWallClock } from '../../src/telemetry/cams/rules/clock';
import { fromRow } from '../../src/telemetry/cams/rules/room';
import { tilesOf, type Mate, type Tile } from '../../src/telemetry/cams/rules/tiles';
import type { Trip } from '../../src/telemetry/cams/rules/ship-trip';
import { buildRow, type Obj } from '../../shared/telemetry/live-model';

provideWallClock();
provideTelemetry(ref(true));
provide(PLACES, new Map());
const q = Object.fromEntries(new URLSearchParams(location.search)) as Record<string, string>;
const now = Date.now();
const list = (v: string | undefined, all: string) => (v ?? all).split(',');
const BOXES = list(q.boxes, '228x540,291x593,391x593,391x637,460x505,471x566,600x750,587x312,900x390,388x256,491x283,957x250,590x380,783x587,1250x320,290x385,292x383,240x970,790x620').map((b) => b.split('x').map(Number));
const CASES = list(q.cases, 'ship,shipcam,foot,footcam,nothing,lost,jump,land,crew2,crew4,crew8');

const actor = (role: string, o: Obj = {}): Obj => ({ vitals: { health: { current: o.hp ?? 100, max: 100 }, oxygen: { current: 0.97, max: 1 }, hunger: { current: 78, max: 100 }, thirst: { current: 71, max: 100 }, body_temperature: { current: 36.6, max: 100 }, heart_rate: o.bpm ?? 118, gravity: 0.98, pressure: 1 }, state: { locomotion: `ACTOR_LOCOMOTION_STATE_${role ? 'SEATED' : 'ON_FOOT'}`, ...(role ? { crew_role: `ACTOR_CREW_ROLE_${role}` } : {}) }, environment: { external_temperature: -18.4, breathable_atmosphere: false } });
const vessel = (o: Obj = {}): Obj => ({ state: { name: 'ANVL_Carrack_1', class_name: o.cls ?? 'DRAK_Corsair', type: 'VEHICLE_TYPE_SPACESHIP', health: 0.71, master_mode: { mode: 'VEHICLE_MASTER_MODE_SCM' }, shields: { level: 0.52, faces: [0.9, 0.38, 0, 0.82] }, annunciators: {}, power: {}, flight: { state: { gear: `VEHICLE_COMPONENT_DEPLOYMENT_STATE_${o.gear ?? 'RETRACTED'}` }, instruments: { speed: o.speed ?? 214, radar_altitude: o.alt ?? 5184, heading: 72, g_meter: { current: 4.1 }, vertical_speed_indicator: o.climb ?? 12, hydrogen_fuel: 0.62, quantum_fuel: 0.64, boost: { reserves: 0.64 } } } } });
const weapons = { weapons: [{ name: 'KLWE_LaserRepeater_S5_877609015626', is_powered: true, ready_to_fire: true }], countermeasures: [{ type: 'COUNTERMEASURE_TYPE_DECOY', amount: 25 }, { type: 'COUNTERMEASURE_TYPE_NOISE', amount: 10 }] };
const gear = { slots: { helmet: 'cds_combat_medium_helmet_01_02_01', core: 'cds_combat_medium_core_01_02_01', arms: 'ccc_medium_armor_arms_01_01_shrike', legs: 'ccc_medium_armor_legs_01_01_shrike', undersuit: 'cds_undersuit_01_02_02', primary1: 'gmni_rifle_ballistic_01', primary2: 'behr_rifle_ballistic_01', sidearm: 'klwe_pistol_energy_01' } };
const lastShip = { shipKey: 'x', name: 'Cutlass Black', className: 'DRAK_Cutlass_Black', hull: 64, shields: 48, faces: [0.5, 0.5, 0.4, 0.5], leftAt: new Date(now - 240_000).toISOString() };

function mate(id: string, snapshot: Obj, extra: Obj = {}, lost = false): Mate {
  const at = new Date(lost ? now - 4 * 60_000 : now).toISOString();
  const row = buildRow({ userId: id, username: id.split(' #')[0], clientId: '', snapshot, capturedAt: at, receivedAt: at } as any, { now, events: [] });
  return { row, person: fromRow(row, lost), extra: extra as Mate['extra'] };
}
const NAMES = ['Halden', 'Marrow', 'Tansy Ode', 'Brack', 'Corvane', 'Dunmore', 'Ferro Lyle', 'Orla Finch'];
const ROLES = ['PILOT', 'GUNNER', 'ENGINEER', 'TURRET', 'COPILOT', 'TURRET', 'TURRET', 'TURRET'];
type Made = { tile: Tile; cam: string[]; trip: Trip | null };
function make(name: string, key: string): Made {
  const id = (n: string) => `${n} #${key}`;
  const flying = (o: Obj = {}) => ({ actor: actor('PILOT'), vehicle: vessel(o), weapons });
  const aboard = /^crew(\d)$/.exec(name);
  if (aboard) {
    const mates = NAMES.slice(0, Number(aboard[1])).map((n, i) => mate(id(n), { actor: actor(ROLES[i], { hp: 100 - i * 4, bpm: 88 + i * 9 }), vehicle: vessel(), weapons }, i === 0 ? { contract: { name: 'Claim the derelict near the old mining station' } } : {}));
    return { tile: tilesOf(mates, Object.fromEntries(mates.map((m) => [m.row.id, 'A'])))[0], cam: mates.slice(0, 2).map((m) => m.row.id), trip: null };
  }
  const who = id('Quillon');
  const foot = name.startsWith('foot');
  const snapshot = name === 'nothing' ? {} : foot ? { actor: actor('', { hp: 44, bpm: 152 }) } : name === 'jump' ? flying({ speed: 0, alt: 4e12 }) : name === 'land' ? flying({ speed: 21, alt: 84, climb: -6, gear: 'DEPLOYED' }) : flying();
  const extra = foot ? { gear, lastShip, contract: { name: 'Claim the derelict' } } : {};
  const m = mate(who, snapshot, extra, name === 'lost');
  return { tile: tilesOf([m], { [who]: null })[0], cam: name.endsWith('cam') ? [who] : [], trip: name === 'jump' ? { stage: 'travelling', to: 'Hurston', eta: 80, progress: 0.64, speed: 0.7 * 299_792_458, distance: 1.68e10 } : null };
}
const boxes = BOXES.flatMap(([w, h]) => CASES.filter((c) => !((w === 290 || w === 292) && c.startsWith('crew'))).map((name) => ({ w, h, name, ...make(name, `${w}x${h}${name}`) })));
const speeds = new Map(boxes.filter((b) => b.tile.ship).map((b) => [b.tile.id, Array.from({ length: 120 }, (_, i) => [now / 1000 - 120 + i, 200 + 60 * Math.sin(i / 13)] as [number, number])]));
const notes = new Map(boxes.flatMap((b) => b.tile.mates.map((m) => [m.row.id, { place: 'Port Olisar', events: [{ key: '1', text: 'Health 44%', tag: '', severity: 'alert' as const, at: new Date(now - 24_000).toISOString() }, { key: '2', text: 'Left Cutlass Black', tag: '', severity: 'info' as const, at: new Date(now - 90_000).toISOString() }] }] as const)));
const cams = shallowReactive(new Map<string, Cam>());
onMounted(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 });
  const g = c.getContext('2d')!;
  g.fillStyle = '#243050';
  g.fillRect(0, 0, 640, 360);
  g.fillStyle = '#7c86c8';
  for (let i = 0; i < 8; i++) g.fillRect(i * 80, 120 + i * 8, 40, 200);
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/jpeg'));
  for (let k = 1; k < 4; k++) {
    for (const b of boxes) for (const id of b.cam) cams.set(id, { kind: 'still', at: Date.now() - 1000, blob, seq: k } as Cam);
    await new Promise((r) => setTimeout(r, 250));
  }
  document.body.dataset.ready = '1';
});
</script>

<template>
  <div class="tl sheet">
    <figure v-for="b in boxes" :key="b.tile.id" :data-box="`${b.w}x${b.h}`" :data-case="b.name">
      <div class="cell" :style="{ width: `${b.w}px`, height: `${b.h}px` }">
        <ShipPanel v-if="b.tile.ship && b.tile.mates.length > 1" :tile="b.tile" :cams="cams" :notes="notes" :trip="b.trip" :speeds="speeds" :now="now" />
        <PersonPanel v-else :tile="b.tile" :cams="cams" :note="notes.get(b.tile.mates[0].row.id)" :trip="b.trip" :speeds="speeds" :now="now" :strip="!!q.strip" />
      </div>
      <figcaption>{{ b.w }}x{{ b.h }} {{ b.name }}</figcaption>
    </figure>
  </div>
</template>

<style>
body { background: #0b0b0e; }
.sheet { display: flex; flex-wrap: wrap; align-items: flex-start; gap: 10px; padding: 10px; color: var(--tl-text); font: 13px Inter, 'Segoe UI', sans-serif; }
.sheet figure { margin: 0; }
.sheet .cell { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
.sheet figcaption { font-size: 11px; color: #777; }
</style>
