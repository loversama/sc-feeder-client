<script setup lang="ts">
/** The overview as tight rows: a ship is a tinted line with its crew under it. Columns step back as it narrows. */
import { useFilmed } from '../cams/place';
import VitalMark from '../parts/VitalMark.vue';
import CamsPicture from '../cams/CamsPicture.vue';
import CamsFigure from '../cams/CamsFigure.vue';
import ShipScope from '../parts/ShipScope.vue';
import { lastShipFromBoard, shortAge } from '../../../shared/telemetry/last-ship';
import type { Cam } from '../cams/rules/cams';
import { newestText, type Note } from '../cams/rules/note';
import { etaText, type Doing, type Trip } from '../cams/rules/ship-trip';
import type { Mate } from '../cams/rules/tiles';
import { inC, type Item, type SortKey } from './rules';
import { agoText, IC, lvlHull, lvlVital, shieldFaceColor } from '../../../shared/telemetry/live-model';

const props = defineProps<{ items: Item[]; cams: Map<string, Cam>; notes: Map<string, Note>; doing: Map<string, Doing>; trips: Map<string, Trip>; picture: 'auto' | 'camera' | 'ship'; now: number; sort: SortKey | null; down: boolean }>();
const emit = defineEmits<{ open: [id: string]; sort: [key: SortKey] }>();
const filmed = useFilmed(() => props.cams);
const film = (m: Mate) => props.picture === 'camera' || (props.picture === 'auto' && filmed(m.row.id));
const note = (id: string) => props.notes.get(id);
/** Said in the seat column where the oxygen column has stepped back. */
const lowOxygen = (m: Mate) => m.person.state !== 'lost' && m.row.oxygen !== null && lvlVital(m.row.oxygen) !== 'ok';
const place = (i: Item) => {
  const t = props.trips.get(i.id);
  return t ? [`To ${t.to}${t.eta !== null ? `, ${etaText(t.eta)}` : ''}`, inC(t)].filter(Boolean).join(', ') : (note(i.tile.mates[0].row.id)?.place ?? '');
};
const last = (id: string) => {
  return newestText([id], props.notes, props.now);
};
/** Connection lost: grey, and how old what is shown is, as on the card. */
const stateOf = (i: Item) => (i.tile.state === 'lost' ? `Last seen ${agoText(props.now, i.tile.mates[0].row.live?.receivedAt ?? '').replace(/ ago$/, '')}`.trim() : i.tag);
const shieldOff = (i: Item) => (props.doing.get(i.id)?.shields === 'down' ? 'Down' : 'Off');
const COLUMNS: Array<[string, SortKey | null, string]> = [['Name', 'name', 'name'], ['Seat or state', null, 'state'], ['Place', null, 'place'], ['Heart', 'heart', 'heart'], ['Health', 'health', 'health'], ['Oxygen', null, 'oxygen'], ['Hull', null, 'hull'], ['Shields', null, 'shields'], ['Last', null, 'last']];
/** The ship somebody on foot got out of, in a few words. */
function leftShip(m: Mate) {
  const s = lastShipFromBoard(m.extra?.lastShip);
  if (!s) return null;
  const live = !s.lost && !!m.extra?.live;
  return { name: s.name, live, word: s.lost ? 'lost' : live ? 'LIVE' : shortAge(s.leftAt, props.now) };
}
const HEAD_ICON: Record<string, string> = { heart: IC.heart, health: IC.cross, oxygen: IC.o2 };
const aria = (k: SortKey | null) => (k && props.sort === k ? (props.down ? 'descending' : 'ascending') : undefined);
</script>

<template>
  <table data-test="ov-table">
    <thead>
      <tr><th class="thumb" /><th v-for="[label, key, cls] in COLUMNS" :key="label" :class="cls" :aria-sort="aria(key)"><button v-if="key" type="button" @click="emit('sort', key)"><svg v-if="HEAD_ICON[cls]" viewBox="0 0 24 24" aria-hidden="true"><path :d="HEAD_ICON[cls]" /></svg>{{ label }}</button><template v-else><svg v-if="HEAD_ICON[cls]" viewBox="0 0 24 24" aria-hidden="true"><path :d="HEAD_ICON[cls]" /></svg>{{ label }}</template></th></tr>
    </thead>
    <tbody>
      <template v-for="i in items" :key="i.id">
        <tr v-if="i.ship" class="shipline" :class="[i.tone, { lost: i.tile.state === 'lost' }]" tabindex="0" @click="emit('open', i.tile.mates[0].row.id)" @keydown.enter="emit('open', i.tile.mates[0].row.id)">
          <td class="thumb"><span class="scope-box"><ShipScope compact :class-name="i.tile.ship!.className" :name="i.tile.ship!.name" :type-hint="i.tile.ship!.typeHint" :hull="i.tile.ship!.hull" :shields="i.tile.ship!.shields" :faces="i.tile.ship!.faces" :heading="i.tile.ship!.heading" /></span></td>
          <td class="name"><b>{{ i.title }}</b></td><td class="state" :class="i.tone">{{ stateOf(i) }}</td><td class="place">{{ place(i) || '—' }}</td><td class="heart" /><td class="health" /><td class="oxygen" />
          <td class="hull"><template v-if="i.tile.ship!.hull !== null && i.tile.state !== 'lost'"><i :class="lvlHull(i.tile.ship!.hull)"><s :style="{ width: `${i.tile.ship!.hull}%` }" /></i><b :class="lvlHull(i.tile.ship!.hull)">{{ i.tile.ship!.hull }}%</b></template></td>
          <td class="shields"><template v-if="i.tile.ship!.shields !== null && i.tile.state !== 'lost'"><i><s :style="{ width: `${i.tile.ship!.shields}%`, background: shieldFaceColor(i.tile.ship!.shields) }" /></i><b :class="shieldOff(i) === 'Down' ? 'bad' : 'off'" v-if="!i.tile.ship!.shields">{{ shieldOff(i) }}</b><b v-else :style="{ color: shieldFaceColor(i.tile.ship!.shields) }">{{ i.tile.ship!.shields }}%</b></template></td>
          <td class="last">{{ newestText(i.tile.mates.map((m) => m.row.id), notes, now) }}</td>
        </tr>
        <tr v-for="m in i.tile.mates" :key="m.row.id" :class="{ crewline: i.ship }" tabindex="0" @click="emit('open', m.row.id)" @keydown.enter="emit('open', m.row.id)">
          <td class="thumb"><span v-if="film(m)" class="pic"><CamsPicture :id="m.row.id" :cams="cams" :state="m.person.state" small /></span><span v-else-if="!i.ship" class="fig"><CamsFigure :person="m.person" :gear="m.extra?.gear" /></span></td>
          <td class="name"><b>{{ m.row.name }}</b></td>
          <td class="state" :class="i.ship ? '' : i.tone">{{ i.ship ? m.row.role || m.row.seat : stateOf(i) }}<em v-if="lowOxygen(m)" :class="lvlVital(m.row.oxygen!)">O2 {{ m.row.oxygen }}%</em></td>
          <td class="place">{{ i.ship ? '' : place(i) || '—' }}</td>
          <td class="heart"><template v-if="m.person.bpm && m.person.state !== 'lost'"><VitalMark kind="heart" shape="icon" :value="m.person.bpm" :level="m.person.heart" />{{ m.person.bpm }}</template></td>
          <td class="health"><template v-if="m.row.health !== null && m.person.state !== 'lost'"><i :class="lvlVital(m.row.health)"><s :style="{ width: `${m.row.health}%` }" /></i><b :class="lvlVital(m.row.health)">{{ m.row.health }}%</b></template></td>
          <td class="oxygen"><template v-if="m.row.oxygen !== null && m.person.state !== 'lost'"><i :class="lvlVital(m.row.oxygen)"><s :style="{ width: `${m.row.oxygen}%` }" /></i><b :class="lvlVital(m.row.oxygen)">{{ m.row.oxygen }}%</b></template></td>
          <td class="hull" /><td class="shields" />
          <td class="last">{{ last(m.row.id) }}<template v-for="l in i.ship ? [] : [leftShip(m)]" :key="m.row.id"><span v-if="l" class="leftship" :class="{ live: l.live }">{{ l.name }} <em>{{ l.word }}</em></span></template></td>
        </tr>
      </template>
    </tbody>
  </table>
</template>

<style scoped>
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 12.5px; font-variant-numeric: tabular-nums; }
th { position: sticky; top: 0; z-index: 1; height: 30px; padding: 0 8px; text-align: left; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); background: var(--tl-panel); border-bottom: 1px solid var(--tl-line); }
th svg { display: inline-block; width: 11px; height: 11px; margin-right: 4px; vertical-align: -1px; fill: none; stroke: currentColor; stroke-width: 2.4; }
td.heart { --vm-size: 11px; } td.heart > * { margin-right: 4px; vertical-align: -1px; }
th button { padding: 0; border: 0; background: none; font: inherit; letter-spacing: inherit; text-transform: inherit; color: inherit; cursor: pointer; } th[aria-sort] button { color: #fff; }
.scope-box :deep(.arm), .scope-box :deep(.labels), .scope-box :deep(.hdg), .scope-box :deep(.compass), .scope-box :deep(.lubber) { display: none; }
td.heart :deep(.vm.heart.ok) { --vm-col: var(--tl-heart); }
.lost .scope-box { filter: grayscale(1) brightness(0.8); }
.thumb .fig > * { width: 100%; height: 100%; padding: 0; background: none; }
tr { cursor: pointer; } tbody tr:hover { background: var(--tl-raise); } tbody tr:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
td em { display: none; margin-left: 8px; font-style: normal; } td em.warn { color: var(--tl-warn); } td em.bad { color: var(--tl-bad); }
td { height: 44px; padding: 0 8px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; border-bottom: 1px solid var(--tl-line-soft); }
@media (pointer: coarse) { td { height: 44px; } }
.shipline { background: color-mix(in srgb, var(--tl-acc) 8%, transparent); } .shipline.warn { background: color-mix(in srgb, var(--tl-warn) 10%, transparent); } .shipline.bad { background: color-mix(in srgb, var(--tl-bad) 12%, transparent); }
.thumb { width: 80px; } .name { width: 22%; } .state { width: 18%; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-dim); } th.state { font-weight: 700; } td.heart, th.heart { width: 72px; } th { white-space: nowrap; }
.leftship { display: block; color: var(--tl-faint); } .leftship.live { color: var(--tl-text); } .leftship em { display: inline; margin: 0; font-style: normal; } .leftship.live em { color: var(--tl-acc); font-weight: 800; }
b.off { color: var(--tl-faint); } b.bad { color: var(--tl-bad); }
.name b { color: #fff; font-weight: 600; } .crewline .name { padding-left: 26px; } .shipline .name b { font-weight: 800; }
.thumb > span, .thumb > img { display: block; margin: 0 auto; } .thumb > .pic { width: 60px; height: 34px; display: grid; } .pic > * { width: 60px; height: 34px; } .pic :deep(.stamp) { display: none; } .thumb > .scope-box { width: 36px; height: 36px; } .thumb > .fig { width: 30px; height: 40px; }
i { display: inline-block; vertical-align: middle; width: calc(100% - 46px); max-width: 96px; height: 7px; margin-right: 8px; background: rgba(255, 255, 255, 0.09); -webkit-mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); }
s { display: block; height: 100%; background: var(--tl-data, #ececf1); } i.warn s { background: var(--tl-warn); } i.bad s { background: var(--tl-bad); } b.warn, .state.warn { color: var(--tl-warn); } b.bad, .state.bad { color: var(--tl-bad); }
@container ov (max-width: 1199px) { .oxygen, .last { display: none; } td em { display: inline; } .place { width: 11%; } td.heart, th.heart { width: 68px; } }
@container ov (max-width: 799px) { .place { display: none; } }
@container ov (max-width: 639px) { i { display: none; } .thumb { width: 66px; } .name { width: 28%; } .state { width: 18%; } .health { width: 62px; } .hull, .shields { width: 58px; } }
/* the smallest window: the readings of a person; the ship's numbers are on its card */
@container ov (max-width: 479px) { .hull, .shields { display: none; } td, th { padding: 0 4px; } .state { width: 26%; white-space: normal; } .name { width: auto; } }
</style>
