<script setup lang="ts">
/**
 * One ship on the wall: the crew's cams, the ship with its shields, and one line for what it is doing. Vitals stay
 * small unless somebody aboard is in trouble.
 */
import { computed } from 'vue';
import CamsPicture from './CamsPicture.vue';
import ShipScope from '../parts/ShipScope.vue';
import type { Cam } from './rules/cams';
import { HEART } from './rules/icons';
import { WORD } from './rules/room';
import { shipLine } from './rules/ship';
import type { Tile } from './rules/tiles';
import { lvlHull, shieldFaceColor, type Ship } from '../../../shared/telemetry/live-model';
import { etaText, type Doing, type Trip } from './rules/ship-trip';
import { CALM } from './rules/doing';

const props = withDefaults(defineProps<{ tile: Tile; cams?: Map<string, Cam> | null; state?: Doing; trip?: Trip | null; effect?: boolean; size?: 'wall' | 'strip' }>(), { cams: null, state: () => CALM, trip: null, effect: false, size: 'wall' });
const emit = defineEmits<{ pick: [id: string] }>();
const ship = computed(() => props.tile.ship as Ship);
const crew = computed(() => props.tile.mates);
const lost = computed(() => props.tile.state === 'lost');
/** Up to four cams; of a larger crew those with a picture first. */
const filming = computed(() => {
  const all = crew.value;
  if (!props.cams) return [];
  if (props.size === 'wall' && all.length <= 4) return all;
  const has = (id: string) => Number(props.cams!.has(id));
  return [...all].sort((x, y) => has(y.row.id) - has(x.row.id)).slice(0, props.size === 'strip' ? 1 : 4);
});
const list = computed(() => (lost.value ? [] : props.state.problems));
const doing = computed(() => props.state.now);
const TITLE = { cruise: 'Flight', fight: 'Fight', jump: 'Jump', landing: 'Landing', damage: 'Damage' };
const title = computed(() => (lost.value ? 'No signal' : doing.value === 'cruise' && !ship.value.flight ? '' : doing.value === 'landing' && ship.value.landed ? 'On the ground' : TITLE[doing.value]));
const numbers = computed(() => (lost.value ? [] : shipLine(ship.value, doing.value)));
const level = computed(() => (lost.value ? 'is-lost' : list.value.some((p) => p.level === 'bad') || props.tile.state === 'down' ? 'is-bad' : list.value.length || props.tile.state === 'hurt' ? 'is-warn' : ''));
const said = computed(() => [ship.value.name, title.value, ...list.value.map((p) => p.title), ...crew.value.map((m) => [m.row.name, WORD[m.person.state]].filter(Boolean).join(' '))].filter(Boolean).join(', '));
</script>

<template>
  <button type="button" class="ship" :class="[`at-${size}`, level]" :aria-label="said" @click="emit('pick', crew[0].row.id)">
    <span class="in">
      <span v-if="filming.length" class="cams" :class="`n${filming.length}`">
        <CamsPicture v-for="m in filming" :key="m.row.id" :id="m.row.id" :cams="cams!" :name="m.row.name" :state="m.person.state" :effect="effect" :small="size === 'strip'" />
      </span>
      <span class="body">
        <span class="t"><b>{{ ship.name }}</b><i v-if="size === 'wall' && title">{{ title }}</i></span>
        <span class="scopebox"><ShipScope compact :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></span>
        <span v-if="size === 'wall' && !lost" class="hs">
          <span v-if="ship.hull !== null"><small>Hull</small><b :class="lvlHull(ship.hull)">{{ ship.hull }}%</b></span>
          <span v-if="ship.shields !== null"><small>Shields</small><b v-if="ship.shields" :style="{ color: shieldFaceColor(ship.shields) }">{{ ship.shields }}%</b><b v-else :class="state.shields === 'down' ? 'bad' : 'off'">{{ state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : '0%' }}</b></span>
        </span>
      </span>
      <span v-if="size === 'wall'" class="foot">
        <span v-if="list.length" class="words"><em v-for="p in list.slice(0, 2)" :key="p.title" :class="p.level">{{ p.title }}</em></span>
        <span class="row">
          <span v-if="trip && doing === 'jump'" class="jump"><span><small>Jumping to</small><b>{{ trip.to }}</b></span><span v-if="trip.progress !== null" class="bar"><i :style="{ width: `${trip.progress * 100}%` }" /></span><span v-if="trip.eta !== null"><small>Time left</small><b>{{ etaText(trip.eta) }}</b></span></span>
          <template v-else><span v-for="n in numbers" :key="n.label" class="n"><small>{{ n.label }}</small><b>{{ n.value }}<u>{{ n.unit }}</u></b></span></template>
          <span class="crew"><span v-for="m in crew" :key="m.row.id" :class="m.person.state === 'down' ? 'bad' : m.person.heart"><b>{{ m.row.name }}</b><small>{{ m.row.role || m.row.seat }}</small><em v-if="WORD[m.person.state]">{{ WORD[m.person.state] }}</em><em v-else-if="m.person.bpm"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ m.person.bpm }}</em></span></span>
        </span>
      </span>
    </span>
  </button>
</template>

<style scoped>
.ship { --c: var(--tl-acc); --b: 1px; display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; padding: var(--b); border: 0; text-align: left; font: inherit; color: var(--tl-text); cursor: pointer; container-type: size; background: linear-gradient(180deg, color-mix(in srgb, var(--c) 55%, transparent), var(--tl-line)); clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px); }
.ship.is-warn { --c: var(--tl-warn); --b: 2px; background: var(--c); } .ship.is-bad { --c: var(--tl-bad); --b: 2px; background: var(--c); }
.ship.is-lost { --c: var(--tl-faint); } .is-lost .scopebox { filter: grayscale(1) brightness(0.62); }
.in { width: 100%; height: 100%; display: grid; grid-template: minmax(0, 1fr) auto / minmax(0, 1fr) minmax(0, min(62cqh, 40cqw)); background: var(--tl-panel); clip-path: polygon(11px 0, 100% 0, 100% calc(100% - 11px), calc(100% - 11px) 100%, 0 100%, 0 11px); }
.ship:focus-visible { outline: none; } .ship:focus-visible .in { box-shadow: inset 0 0 0 3px var(--tl-acc-hi); }
.cams { display: grid; gap: 2px; min-width: 0; min-height: 0; } .n2 { grid-template-columns: 1fr 1fr; } .n3, .n4 { grid-template: 1fr 1fr / 1fr 1fr; } .n3 > :first-child { grid-row: span 2; }
.body { grid-column: 2; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: radial-gradient(ellipse 80% 60% at 50% 50%, color-mix(in srgb, var(--c) 15%, transparent), transparent); }
.in > .body:first-child { grid-column: 1 / -1; }
.t { flex: none; display: flex; align-items: baseline; justify-content: space-between; gap: 8px; padding: 9px 12px 0; } .t b { font-size: clamp(14px, 4.6cqh, 19px); line-height: 1.15; font-weight: 800; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; } .t i { flex: none; font-style: normal; font-size: 12px; font-weight: 650; color: var(--tl-acc-hi); }
.scopebox { flex: 1; min-height: 0; display: grid; place-items: center; container-type: size; } .scopebox > * { width: min(100cqw, 100cqh); }
.hs { flex: none; display: flex; justify-content: space-evenly; gap: 8px; padding: 0 8px 8px; } .hs > span { display: flex; align-items: baseline; gap: 6px; } .hs b { font-size: clamp(15px, 5.6cqh, 24px); font-weight: 800; }
small { font-size: 11.5px; color: var(--tl-dim); } .bad { color: var(--tl-bad); } b.warn { color: var(--tl-warn); } b.off { color: var(--tl-dim); }
.foot { grid-column: 1 / -1; border-top: 1px solid color-mix(in srgb, var(--c) 40%, transparent); }
.words { display: flex; gap: 6px; padding: 8px 12px 0; } .words em { --w: var(--tl-warn); flex: 1; min-width: 0; font-style: normal; font-size: 13.5px; font-weight: 700; line-height: 1.2; padding: 5px 10px; border-left: 3px solid var(--w); background: linear-gradient(90deg, color-mix(in srgb, var(--w) 20%, transparent), transparent 90%); } .words em.bad { --w: var(--tl-bad); color: var(--tl-text); }
.row { display: flex; align-items: center; gap: clamp(10px, 2.6cqw, 26px); padding: 8px 12px; min-width: 0; }
.n, .jump > span:not(.bar) { flex: none; display: flex; flex-direction: column; line-height: 1.15; } .n b, .jump b { font-size: clamp(15px, 5.2cqh, 23px); font-weight: 750; font-variant-numeric: tabular-nums; white-space: nowrap; } u { text-decoration: none; font-size: 0.6em; font-weight: 600; color: var(--tl-dim); margin-left: 3px; }
.jump { flex: 1; display: flex; align-items: center; gap: 12px; min-width: 0; } .bar { flex: 1; min-width: 40px; height: 6px; background: var(--tl-line-soft); } .bar i { display: block; height: 100%; background: var(--tl-acc); }
.crew { margin-left: auto; display: flex; gap: clamp(8px, 2cqw, 20px); min-width: 0; overflow: hidden; } .crew > span { display: grid; grid-template-columns: auto auto; column-gap: 8px; align-items: center; line-height: 1.2; color: var(--tl-acc-hi); } .crew > .warn { color: var(--tl-warn); } .crew > .bad { color: var(--tl-bad); }
.crew b { color: var(--tl-text); font-size: 13px; white-space: nowrap; } .crew small { grid-row: 2; white-space: nowrap; } .crew em { grid-row: span 2; font-style: normal; font-weight: 800; font-size: 16px; display: flex; align-items: center; gap: 4px; font-variant-numeric: tabular-nums; } svg { width: 0.8em; height: 0.8em; fill: currentColor; }
/* A turning ship would draw 60 frames a second in every small panel. */
.scopebox :deep(*) { transition: none !important; }
@container (max-width: 640px) { .hs { gap: 6px; padding-inline: 2px; } .hs b { font-size: clamp(14px, 5cqh, 20px); } .hs > span { flex-direction: column; align-items: center; gap: 0; } }
@container (max-width: 470px) { .n2 { grid-template: 1fr 1fr / 1fr; } .t i { display: none; } .crew small { display: none; } .crew em { grid-row: auto; } }
@container (max-width: 570px) { .row { flex-wrap: wrap; row-gap: 8px; } .crew { width: 100%; margin: 0; flex-wrap: wrap; row-gap: 6px; } }
.at-strip .in { grid-template: minmax(0, 1fr) / 1.15fr 1fr; } .at-strip .cams > :nth-child(n + 2) { display: none; } .at-strip .cams { grid-template: 1fr / 1fr; } .at-strip .t { padding: 5px 8px 0; } .at-strip .t b { font-size: 12.5px; }
</style>
