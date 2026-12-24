<script setup lang="ts">
/**
 * The small form, for many people: who, how, where. A person, or a ship with a line for each of its crew.
 * No camera, no Flight, no guns: those are one click away.
 */
import { computed } from 'vue';
import CamsFigure from '../cams/CamsFigure.vue';
import CamsPanel from '../cams/CamsPanel.vue';
import CrewVitals from '../parts/CrewVitals.vue';
import ShipScope from '../parts/ShipScope.vue';
import VitalMark from '../parts/VitalMark.vue';
import { CALM } from '../cams/rules/doing';
import type { Note } from '../cams/rules/note';
import { lastSeen } from '../cams/rules/room';
import type { Doing, Trip } from '../cams/rules/ship-trip';
import type { Mate, Tile } from '../cams/rules/tiles';
import { itemOf } from '../overview/rules';
import { agoText, lvlHull, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';
import { lastShipFromBoard } from '../../../shared/telemetry/last-ship';

const props = withDefaults(defineProps<{ tile: Tile; note?: Note; doing?: Doing; trip?: Trip | null; now: number }>(), { note: undefined, doing: () => CALM, trip: null });
const emit = defineEmits<{ open: [id: string] }>();
/** Crew lines a panel has room for; the rest are counted. */
const MOST = 6;
const item = computed(() => itemOf(props.tile, props.doing));
const ship = computed(() => props.tile.ship);
const mates = computed(() => props.tile.mates);
const lead = computed(() => mates.value[0]);
const solo = computed(() => mates.value.length === 1);
const lost = computed(() => props.tile.state === 'lost');
const shown = computed(() => (mates.value.length > MOST ? mates.value.slice(0, MOST - 1) : mates.value));
const tag = computed(() => {
  if (lost.value) return lastSeen(agoText(props.now, lead.value.row.live?.receivedAt ?? '').replace(/ ago$/, ''));
  if (item.value.trouble) return solo.value ? item.value.short : item.value.tag;
  if (props.trip) return 'In quantum';
  return solo.value && ship.value ? ship.value.name : item.value.tag;
});
/** The ship they got out of, only while it says something of now: a crew member still reports it, or it is lost. */
const left = computed(() => {
  const extra = lead.value.extra;
  const s = !ship.value && extra?.lastShip ? lastShipFromBoard(extra.lastShip) : null;
  return s && (s.lost || extra!.live) ? { name: s.name, lost: !!s.lost } : null;
});
const vitalsOf = (m: Mate) => (lost.value ? { ...m.row, heartRate: 0, health: null, oxygen: null, hunger: null, thirst: null } : m.row);
const say = (m: Mate) => [m.row.name, m.person.bpm ? `${m.person.bpm} beats a minute` : '', m.row.health === null ? '' : `health ${m.row.health}%`].filter(Boolean).join(', ');
</script>

<template>
  <div class="sm" :class="{ big: !solo }">
    <CamsPanel :title="solo ? lead.row.name : ship!.name" :tag="tag" :tone="item.tone" flush>
      <div class="in" :class="{ lost, foot: !ship }">
        <div class="art">
          <ShipScope v-if="ship" compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="doing.faces" />
          <CamsFigure v-else :person="lead.person" :gear="lead.extra?.gear" />
        </div>
        <div v-if="solo" class="one">
          <div class="cv"><CrewVitals :row="vitalsOf(lead)" :running="true" /></div>
          <p v-if="ship" class="hs">
            <template v-if="ship.hull !== null"><small>Hull</small><b :class="lost ? '' : lvlHull(ship.hull)">{{ lost ? '—' : ship.hull }}</b></template>
            <template v-if="ship.shields !== null"><small>Shields</small><b :style="{ color: ship.shields && !lost ? shieldFaceColor(ship.shields) : '' }">{{ lost ? '—' : ship.shields || (doing.shields === 'down' ? 'Down' : 'Off') }}</b></template>
          </p>
          <p v-else-if="left" class="left" :class="{ gone: left.lost }"><span>{{ left.name }}</span><b>{{ left.lost ? 'Lost' : 'Live' }}</b></p>
          <p v-else><span>{{ note?.place }}</span></p>
        </div>
        <div v-else class="one">
          <ul>
            <li v-for="m in shown" :key="m.row.id">
              <button type="button" :aria-label="say(m)" @click="emit('open', m.row.id)">
                <b>{{ m.row.name }}</b>
                <template v-if="m.person.bpm && !lost"><VitalMark kind="heart" shape="icon" :value="m.person.bpm" :level="m.person.heart" /><i :class="m.person.heart">{{ m.person.bpm }}</i></template><template v-else><span /><i /></template>
                <i :class="m.row.health === null || lost ? '' : lvlVital(m.row.health)">{{ m.row.health === null || lost ? '' : `${m.row.health}%` }}</i>
              </button>
            </li>
            <li v-if="shown.length < mates.length" class="more">+{{ mates.length - shown.length }} more</li>
          </ul>
          <p class="hs">
            <template v-if="ship!.hull !== null"><small>Hull</small><b :class="lost ? '' : lvlHull(ship!.hull)">{{ lost ? '—' : ship!.hull }}</b></template>
            <template v-if="ship!.shields !== null"><small>Shields</small><b :style="{ color: ship!.shields && !lost ? shieldFaceColor(ship!.shields) : '' }">{{ lost ? '—' : ship!.shields || (doing.shields === 'down' ? 'Down' : 'Off') }}</b></template>
            <span v-if="!trip && note?.place" class="place">{{ note.place }}</span>
          </p>
        </div>
      </div>
    </CamsPanel>
    <button type="button" class="hit" :aria-label="`Open ${solo ? lead.row.name : ship!.name}`" @click="emit('open', lead.row.id)" />
  </div>
</template>

<style scoped>
.sm { position: relative; display: grid; grid-template-columns: minmax(0, 1fr); min-width: 0; min-height: 0; font-variant-numeric: tabular-nums; }
.sm > :first-child { min-height: 0; }
.sm :deep(.void-panel-h) { height: 26px; gap: 7px; padding: 0 9px 0 12px; }
.sm :deep(.ttl) { font-size: 11px; letter-spacing: 0.1em; flex: 0 1 auto; }
.sm :deep(.tag) { font-size: 9.5px; letter-spacing: 0.08em; flex: 0 0 auto; max-width: 62%; }
.sm :deep(.void-panel-b) { min-height: 0; }
.hit { position: absolute; inset: 0; z-index: 1; border: 0; padding: 0; background: none; cursor: pointer; } .hit:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -3px; }
.in { flex: 1; min-height: 0; display: grid; grid-template-columns: 72px minmax(0, 1fr); gap: 8px; padding: 5px 10px 5px 8px; }
/* beside rows: the ring or the figure starts where the first row does, never halfway down */
.art { --fig-at: 50% 0; min-height: 0; min-width: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); } .in:not(.foot) .art { height: 72px; align-self: start; } .art :deep(*) { transition: none !important; } .art :deep(.fig) { padding: 0; }
.lost .art { filter: grayscale(1) brightness(0.62); }
.one { min-width: 0; min-height: 0; display: flex; flex-direction: column; justify-content: space-between; } .cv { height: 54px; } .cv :deep(.in) { justify-content: flex-start; }
p { margin: 0; height: 18px; flex: none; display: flex; align-items: center; gap: 4px; font-size: 11.5px; color: var(--tl-dim); white-space: nowrap; overflow: hidden; }
p span { min-width: 0; overflow: hidden; text-overflow: ellipsis; } p b { color: #fff; margin-right: 6px; }
.left b { color: var(--tl-acc); font-size: 9.5px; letter-spacing: 0.14em; text-transform: uppercase; } .left.gone b { color: var(--tl-bad); }
.place { margin-left: auto; }
small { font-size: 9px; font-weight: 700; text-transform: uppercase; color: var(--tl-faint); }
ul { margin: 0; padding: 0; list-style: none; flex: 1; min-height: 0; display: grid; grid-template-columns: 1fr 1fr; grid-auto-rows: 22px; align-content: start; column-gap: 14px; }
li { min-width: 0; display: grid; } li.more { align-content: center; font-size: 12px; color: var(--tl-dim); }
li button { position: relative; z-index: 2; min-width: 0; display: grid; grid-template-columns: minmax(0, 1fr) 12px 26px 38px; gap: 5px; align-items: center; padding: 0; border: 0; background: none; font: inherit; font-size: 12.5px; color: inherit; text-align: left; cursor: pointer; --vm-size: 12px; }
li button:focus-visible { outline: 2px solid var(--tl-acc-hi); }
li b { color: #fff; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } li i { font-style: normal; text-align: right; color: var(--tl-text); }
.warn { color: var(--tl-warn) !important; } .bad { color: var(--tl-bad) !important; }
</style>
