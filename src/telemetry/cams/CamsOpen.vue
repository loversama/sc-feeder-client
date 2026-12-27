<script setup lang="ts">
/**
 * One person or ship, opened from the wall: the cam large, and around it everything they share, as on our own Telemetry
 * page. Columns of panels: a part nobody shares is simply not there and its neighbours take the room.
 */
import { jumpSpeed } from './rules/ship-trip';
import { useFilmed } from './place';
import { vitalList } from '../../../shared/telemetry/vitals';
import VitalMark from '../parts/VitalMark.vue';
import CamsBody from './CamsBody.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import CamsPicture from './CamsPicture.vue';
import CamsTrace from './CamsTrace.vue';
import CamsPanel from './CamsPanel.vue';
import CamsBar from './CamsBar.vue';
import CamsOpenVitals from './CamsOpenVitals.vue';
import ShipScope from '../parts/ShipScope.vue';
import CamsLead from './CamsLead.vue';
import FlightOf from '../people/FlightOf.vue';
import type { Speeds } from '../people/flight-of';
import type { Cam } from './rules/cams';
import { useWallClock } from './rules/clock';
import { HEART } from './rules/icons';
import type { Contract } from './rules/feed';
import type { Spot } from './rules/places';
import { lastSeen, WORD } from './rules/room';
import type { Mate, Tile } from './rules/tiles';
import { agoText, eventView, isNoiseEvent, lvlHull, lvlTank, lvlVital, shieldFaceColor, type BoardEvent } from '../../../shared/telemetry/live-model';
import type { Doing, Trend, Trip } from './rules/ship-trip';
import { CALM } from './rules/doing';

const props = withDefaults(defineProps<{ who: Mate; tile: Tile; cams: Map<string, Cam>; events: BoardEvent[]; effect?: boolean; back?: string; state?: Doing; trip?: Trip | null; trend?: Trend | null; spot?: Spot | null; contract?: Contract | null; /** A crew member of your own ship: their vitals, and the ship's flight panel (slot `lead`) where the leading panel stands. */ full?: boolean; /** It is you: without a camera there is no picture box. */ self?: boolean; /** The words of a second button beside Back; '' = none. */ more?: string }>(), { full: false, self: false, more: '', effect: false, back: 'Everybody', state: () => CALM, trip: null, trend: null, spot: null, contract: null });
const emit = defineEmits<{ close: []; mate: [id: string]; more: [] }>();
/** Ages in the list of events: once every few seconds is enough. */
const now = ref(Date.now());
const wallClock = useWallClock();
let leave: (() => void) | undefined;
onMounted(() => (leave = wallClock.look((t) => t - now.value > 4900 && (now.value = t))));
onBeforeUnmount(() => leave?.());
const icon = ref<SVGElement | null>(null);
const row = computed(() => props.who.row);
const ship = computed(() => props.tile.ship);
const lost = computed(() => props.who.person.state === 'lost');
/** Without a connection the last numbers are not now. */
const known = computed(() => !!ship.value?.flight && !lost.value);
const feed = computed(() => props.events.filter((e) => !isNoiseEvent(e)).slice(0, 20).map(eventView));
const list = computed(() => (ship.value && !lost.value ? props.state.problems : []));
const doing = computed(() => props.state.now);
/** The leading panel is the Pilot page's Flight; a fight and damage have their own, which say what Flight doesn't. */
const flying = computed(() => doing.value !== 'fight' && doing.value !== 'damage');
const speeds = computed<Speeds>(() => props.trend?.speed.map((v, i) => [i, v]) ?? []);
/** Decoys and noise, beside the tanks. */
const counts = computed(() => (lost.value ? [] : (ship.value?.cms ?? [])));
const countText = computed(() => counts.value.map((c) => `${c.label === 'Decoy' ? 'Decoys' : c.label} ${c.amount}`).join(' · '));
const countTone = computed(() => (counts.value.some((c) => c.amount === 0) ? 'bad' : counts.value.some((c) => c.amount <= 5) ? 'warn' : 'acc'));
/** Opened shows no less than the tile: speed, mode, height and guns, whatever the leading panel is about. */
const cells = computed(() => {
  const s = ship.value;
  if (!s || lost.value) return [];
  const read = (label: string) => s.readouts.find((r) => r.label === label);
  const speed = read('Speed');
  const going = props.trip && !Number(speed?.value) ? jumpSpeed(props.trip) : '';
  const moving = speed && !(props.trip && !Number(speed.value));
  const height = read('Altitude');
  const guns = s.weapons.reduce((n, w) => n + w.count, 0);
  const ready = s.weapons.reduce((n, w) => n + (w.state === 'ready' ? w.count : 0), 0);
  const said = props.full || (flying.value && (known.value || !!props.trip));
  return [
    // the flight panel says these
    ...(speed && (moving || going) && !said ? [['Speed', moving ? speed.value : going, moving ? (speed.unit ?? '') : 'c']] : []),
    ...(s.mode && !said ? [['Mode', s.modeLabel, '']] : []),
    ...(height && !said ? [['Altitude', height.value, height.unit ?? '']] : []),
    ...(guns ? [['Guns ready', String(ready), `/ ${guns}`]] : []),
  ];
});
const SIDES: Record<number, string[]> = { 2: ['Front', 'Rear'], 4: ['Front', 'Right', 'Rear', 'Left'] };
const faces = computed(() => (!ship.value || lost.value ? [] : (SIDES[ship.value.faces.length] ?? []).map((label, i) => ({ label, pct: ship.value!.faces[i], why: props.state.faces[i] }))));
const tanks = computed(() => [['Hydrogen', ship.value?.h2], ['Quantum', ship.value?.qt], ['Boost', doing.value === 'fight' ? null : ship.value?.boost]].filter((t): t is [string, number] => t[1] != null));
const rings = computed(() => (lost.value ? [] : vitalList(row.value).filter((v) => v.pct !== null)));
const bpm = computed(() => props.who.person.bpm);
const heart = computed(() => props.who.person.heart);
/** A lost connection is said by the age of what is shown; NO SIGNAL is only ever the camera. */
const word = computed(() => (lost.value ? lastSeen(agoText(now.value, row.value.live?.receivedAt ?? '').replace(/ ago$/, '')) : WORD[props.who.person.state]));
const filmed = useFilmed(() => props.cams);
const camera = computed(() => filmed(row.value.id));
/** A person on foot who shares a camera and nothing else: it takes the page. */
const solo = computed(() => !ship.value && camera.value && !bpm.value && !rings.value.length && !word.value && !props.who.extra?.gear);
/** Nothing that lists: what there is takes the room, the vitals in their large form. */
/**
 * A damage list of a few lines, or fuel alone, doesn't fill a column: it goes under the crew and the ship gets the
 * width. With a camera the grid has its own places for them.
 */
const thin = computed(() => {
  const s = ship.value;
  if (!s || props.full || camera.value || props.trip) return false;
  return known.value ? doing.value === 'damage' && list.value.length <= 4 && !s.power.some((p) => p.label !== 'Shield emit') : fuel.value;
});
const roomy = computed(() => !ship.value && !feed.value.length && !props.contract);
/** A list of a few lines: it is only as high as they are, and the vitals take the large form. */
const few = computed(() => !ship.value && !roomy.value && feed.value.length <= 6);
/**
 * No camera, on foot: the vitals stand under the figure when there is something for the other column. Decided when the
 * person is opened and kept, so that one more event doesn't move them.
 */
const stack = ref(false);
watch(() => row.value.id, () => (stack.value = !ship.value && (!!props.contract || feed.value.length >= 4)), { immediate: true });
const noVitals = computed(() => !ship.value && !bpm.value && !rings.value.length);
const air = computed(() => (lost.value ? [] : row.value.env));
const seat = (m: Mate) => m.row.role || m.row.seat;
/** Yourself without a camera: Back and your name in one line, no box. */
const bare = computed(() => props.self && !props.cams.get(row.value.id));
const fuel = computed(() => tanks.value.length > 0 || counts.value.length > 0);
/** No picture, as `CamsPicture` sees it: the rectangle is small and the telemetry gets the room. */
const blind = computed(() => !camera.value);
</script>

<template>
  <section class="open" :class="[ship ? 'is-ship' : 'is-foot', { blind, full, dry: !fuel, solo, roomy, few, stack, many: !!ship && tile.mates.length > 4, one: !!ship && tile.mates.length === 1, novit: noVitals, only: noVitals && roomy, nofeed: !feed.length }]" :style="{ '--crew': `${34 + tile.mates.length * 44}px` }" :aria-label="ship ? `${row.name}, ${ship.name}` : row.name">
    <div class="col a">
      <div v-if="!ship && blind && !bare" class="big strip">
        <button v-if="back" type="button" class="x" @click="emit('close')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>{{ back }}</button>
        <b class="nm" :title="row.name">{{ row.name }}</b>
        <CamsPicture :id="row.id" :key="row.id" :cams="cams" :state="who.person.state" strip />
        <button v-if="more" type="button" class="x more" @click="emit('more')">{{ more }}</button>
      </div>
      <div v-else :class="bare ? 'big line' : ['big', { named: back }]">
        <CamsPicture v-if="!bare" :id="row.id" :key="row.id" :cams="cams" :name="row.name" :state="who.person.state" :effect="effect" :quiet="!!ship" />
        <div v-if="back || more" class="tools">
          <button v-if="back" type="button" class="x" @click="emit('close')"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>{{ back }}</button>
          <button v-if="more" type="button" class="x more" @click="emit('more')">{{ more }}</button>
        </div>
        <p v-if="bare" class="me"><b>{{ row.name }}</b><small v-if="seat(who)">{{ seat(who) }}</small></p>
      </div>
      <CamsPanel v-if="ship && tile.mates.length > 1" title="Crew" :tag="`${tile.mates.length} aboard`" class="crew" flush>
        <button v-for="m in tile.mates" :key="m.row.id" type="button" class="mate" :class="{ on: m.row.id === row.id }" :aria-pressed="m.row.id === row.id" @click="emit('mate', m.row.id)">
          <span class="pic"><CamsPicture :id="m.row.id" :cams="cams" :state="m.person.state" :effect="effect" small quiet /></span>
          <span class="who" :class="{ said: WORD[m.person.state] }"><b>{{ m.row.name }}</b><small v-if="seat(m)">{{ seat(m) }}</small><i v-if="WORD[m.person.state]" class="under" :class="m.person.state">{{ WORD[m.person.state] }}</i></span>
          <em v-if="WORD[m.person.state]" :class="m.person.state">{{ WORD[m.person.state] }}</em>
          <span v-if="m.person.bpm" class="hr" :class="m.person.heart"><svg viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ m.person.bpm }}</span>
          <span v-if="m.row.health !== null && m.person.state !== 'lost'" class="hp h"><VitalMark kind="health" :value="m.row.health" :level="lvlVital(m.row.health)" /></span>
          <span v-if="m.row.oxygen !== null && m.person.state !== 'lost'" class="hp o"><VitalMark kind="oxygen" :value="m.row.oxygen" :level="lvlVital(m.row.oxygen)" /></span>
        </button>
      </CamsPanel>
      <template v-if="thin && ship">
        <CamsLead v-if="known" class="short" :ship="ship" :now="doing" :clock="now" :list="list" :trip="trip" :trend="trend" />
        <CamsPanel v-if="fuel" title="Fuel" class="gas" :tag="countText" :tone="countTone"><div class="tri"><CamsBar v-for="[k, p] in tanks" :key="k" :label="k" :pct="p" :level="lvlTank(p)" /></div><p v-if="countText" class="cnt" :class="countTone">{{ countText }}</p></CamsPanel>
      </template>
      <CamsPanel v-if="contract && ship" class="job" title="Contract"><p class="pl"><b>{{ contract.name }}</b><small>{{ contract.objective || contract.organization }}</small></p></CamsPanel>
      <template v-if="blind && ship">
        <CamsOpenVitals v-if="full" :row="row" :bpm="bpm" :heart="heart" />
        <CamsPanel v-if="spot" title="Place"><p class="pl"><b>{{ spot.here }}</b><small>{{ spot.system }}</small></p></CamsPanel>
        <CamsPanel v-if="feed.length" class="grow feed" title="Last events" flush><div v-for="e in feed" :key="e.key" class="ev" :class="e.severity"><b>{{ e.tag }}</b><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></div></CamsPanel>
      </template>
    </div>

    <template v-if="ship">
      <div class="col b">
        <CamsPanel class="grow vessel" :class="{ maker: !list.length, long: ship.maker.length > 16 }" :title="ship.name" :tag="list[0]?.title ?? ship.maker" :tone="list[0]?.level ?? (ship.hull !== null && ship.hull < 30 ? 'bad' : 'acc')">
          <div class="dial"><ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" :heading="ship.heading" :face-states="state.faces" /></div>
          <div v-if="!lost" class="hs">
            <CamsBar v-if="ship.hull !== null" label="Hull" :pct="ship.hull" :level="lvlHull(ship.hull)" />
            <CamsBar v-if="ship.shields !== null" label="Shields" :level="!ship.shields && state.shields === 'down' ? 'bad' : ''" :pct="ship.shields" :color="ship.shields ? shieldFaceColor(ship.shields) : ''" :word="ship.shields ? '' : state.shields === 'down' ? 'Down' : state.shields === 'off' ? 'Off' : ''" />
          </div>
          <div v-if="faces.length" class="sides"><CamsBar v-for="f in faces" :key="f.label" :label="f.label" :pct="f.pct" :color="f.pct ? shieldFaceColor(f.pct) : ''" :word="f.pct ? '' : f.why === 'off' ? 'Off' : 'Down'" :level="f.pct || f.why === 'off' ? '' : 'bad'" /></div>
          <div v-if="cells.length" class="tri cells"><span v-for="[k, v, u] in cells" :key="k"><small>{{ k === 'Guns ready' ? 'Guns' : k }}<i v-if="k === 'Guns ready'"> ready</i></small><b>{{ v }}<u v-if="u">{{ u }}</u></b></span></div>
        </CamsPanel>
      </div>
      <div v-if="!thin && (full || known || trip)" class="col c">
        <div v-if="full" class="grow lead slot"><slot name="lead" /></div>
        <div v-else-if="flying" class="grow lead slot"><FlightOf panel :ship="ship" :trip="trip" :speeds="speeds" /></div>
        <CamsLead v-else class="grow lead" :ship="ship" :now="doing" :clock="now" :list="list" :trip="trip" :trend="trend" />
        <CamsPanel v-if="fuel" title="Fuel" class="low gas" :tag="countText" :tone="countTone"><div class="tri"><CamsBar v-for="[k, p] in tanks" :key="k" :label="k" :pct="p" :level="lvlTank(p)" /></div><p v-if="countText" class="cnt" :class="countTone">{{ countText }}</p></CamsPanel>
      </div>
      <div v-if="!blind && (full || spot || feed.length)" class="col d">
        <CamsOpenVitals v-if="full" :class="{ 'grow fill': !spot && !feed.length }" :row="row" :bpm="bpm" :heart="heart" />
        <CamsPanel v-if="spot" title="Place"><p class="pl"><b>{{ spot.here }}</b><small>{{ spot.system }}</small></p></CamsPanel>
        <CamsPanel v-if="feed.length" class="grow feed" title="Last events" flush><div v-for="e in feed" :key="e.key" class="ev" :class="e.severity"><b>{{ e.tag }}</b><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></div></CamsPanel>
      </div>
    </template>

    <template v-else-if="!solo">
      <div class="col b">
        <CamsPanel class="grow" title="Gear" :tag="word || (row.status === 'Unknown' ? '' : row.status)" :tone="word && !lost ? 'bad' : 'acc'">
          <div class="body" :class="who.person.state"><CamsBody :key="row.id" :who="who.person.id" :self="self" :gear="who.extra?.gear" :left="who.extra?.lastShip" :live="who.extra?.live" :now="now" /></div>
        </CamsPanel>
      </div>
      <div class="col c">
        <CamsPanel v-if="bpm || rings.length" class="vitals" title="Vitals" :tone="heart === 'bad' ? 'bad' : 'acc'">
          <div v-if="bpm" class="beat" :class="heart"><p><svg ref="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="HEART" /></svg>{{ bpm }}</p><div class="trace"><CamsTrace :bpm="bpm" :icon="icon" large /></div></div>
          <div v-if="roomy || few" class="dials"><VitalMark v-for="v in rings" :key="v.key" :kind="v.key" shape="ring" :value="v.pct" :level="v.level" /></div>
          <div class="rg"><VitalMark v-for="v in rings" :key="v.key" :kind="v.key" shape="row" :value="v.pct" :level="v.level" /></div>
        </CamsPanel>
        <CamsPanel v-if="spot || air.length" class="surr" title="Location"><p v-if="spot" class="pl line"><b>{{ spot.here }}</b><small>{{ spot.system }}</small></p><div v-if="air.length" class="env"><span v-for="e in air" :key="e.label"><small>{{ e.label }}</small><b :class="e.level">{{ e.value }}</b></span></div></CamsPanel>
        <CamsPanel v-if="contract" class="job" title="Contract"><p class="pl"><b>{{ contract.name }}</b><small>{{ contract.objective || contract.organization }}</small></p></CamsPanel>
        <CamsPanel v-if="feed.length" class="grow feed" title="Last events" flush><div v-for="e in feed" :key="e.key" class="ev" :class="e.severity"><b>{{ e.tag }}</b><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></div></CamsPanel>
      </div>
    </template>
  </section>
</template>

<style scoped>
.rg { --vm-size: 13px; --vm-font: 12.5px; }
.open { --h: var(--tl-heart); position: relative; flex: 1; min-height: 0; display: flex; gap: 8px; font-size: 13px; font-variant-numeric: tabular-nums; }
.col { flex: 1 1 0; } .a { flex-grow: 1.35; } .blind .a { flex-grow: 1; } .blind .col > .big { flex: none; height: clamp(150px, 24cqh, 230px); } .is-ship .b { flex-grow: 1.3; } .is-ship .c { flex-grow: 1.05; } .is-ship .d { flex-grow: 0.72; } .is-foot .b { flex-grow: 1; } .is-foot .c { flex-grow: 1.1; }
.col { min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; } .col > * { flex: none; min-width: 0; } .col > .grow, .col > .big { flex: 1; min-height: 0; overflow: hidden; }
/* the last panel of the side column takes the rest of its height, with or without events */
.col.d > :last-child { flex-grow: 1; }
/* Without a cam the picture stays small, so the last panel of that column takes what is left. */
.blind .a > :last-child:not(.big) { flex-grow: 1; }
.big { position: relative; display: grid; border: 1px solid var(--tl-line); }
.tools { position: absolute; z-index: 2; left: 8px; top: 8px; display: flex; flex-wrap: wrap; gap: 8px; max-width: calc(100% - 16px); } .x.more { padding-left: 14px; } .x { min-height: 44px; padding: 0 16px 0 10px; display: flex; align-items: center; gap: 6px; border: 0; background: rgba(5, 5, 7, 0.78); color: var(--tl-text); font: 700 14px Inter, 'Segoe UI', system-ui, sans-serif; cursor: pointer; } .x:hover { background: var(--tl-raise); } .x svg { width: 18px; fill: none; stroke: currentColor; stroke-width: 2.4; } .x:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; } .named :deep(.name) { top: 58px; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); } b.ok, span.ok { color: var(--tl-acc-hi); } .warn { color: var(--tl-warn); } .bad { color: var(--tl-bad); }
.mate { flex: none; width: 100%; display: flex; align-items: center; gap: 14px; min-height: 52px; padding: 0 14px; border: 0; border-bottom: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; text-align: left; cursor: pointer; } .mate:last-child { border: 0; } .mate.on { background: var(--tl-raise); box-shadow: inset 3px 0 0 var(--tl-acc); } .mate:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; } .mate .pic { flex: none; width: 92px; height: 52px; margin-left: -14px; display: grid; } .who { flex: 1; min-width: 0; } .who b, .who small { display: block; line-height: 1.25; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mate em { font-style: normal; font-weight: 800; font-size: 12px; padding: 2px 7px; background: var(--tl-alarm); color: var(--tl-on-alarm); } .mate em.lost { background: none; color: var(--tl-dim); }
.hr { flex: none; min-width: 58px; font-size: 20px; font-weight: 800; display: flex; align-items: center; gap: 6px; color: #fff; } .hr svg { width: 14px; fill: currentColor; color: var(--tl-heart-hi); } .hr.ok { color: #fff; } .hr.warn { color: var(--tl-warn); } .hr.bad { color: var(--tl-bad); } .hr.warn svg, .hr.bad svg { color: inherit; } .hp { flex: none; min-width: 48px; } .hp small, .hp b { display: block; line-height: 1.15; } .hp b { font-size: 15px; font-weight: 750; } .hp b.ok { color: inherit; }
.pl { margin: 0; } .pl b { display: block; font-size: 17px; line-height: 1.25; } .pl small { font-size: 13px; } .line { display: flex; align-items: baseline; gap: 10px; } .line + .env { margin-top: 8px; }
.vessel :deep(.void-panel-b) { container: vb / size; }
.dial { flex: 1; min-height: 72px; container-type: size; display: grid; place-items: center; margin-bottom: 10px; } .dial > * { width: min(100cqw, 100cqh); } .b :deep(.void-panel-b), .c .grow :deep(.void-panel-b), .d .grow :deep(.void-panel-b) { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.hs, .sides { flex: none; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; } .cells span:only-child { grid-column: 1 / -1; }
b > u { text-decoration: none; margin-left: 3px; font-size: 0.5em; font-weight: 600; color: var(--tl-dim); }
.col > .low { height: 104px; } .tri { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 16px; } .tri.cells { gap: 1px; } .cells { flex: none; gap: 1px; background: var(--tl-line-soft); border: 1px solid var(--tl-line-soft); } .cells span { min-width: 0; overflow: hidden; padding: 4px 8px; background: var(--tl-panel); } .cells small { display: block; letter-spacing: 0.1em; } .cells b { font-size: 16px; font-weight: 700; color: #fff; white-space: nowrap; } .cells u { text-decoration: none; margin-left: 3px; font-size: 11px; color: var(--tl-dim); } .low :deep(.void-panel-b) { flex: 1; display: grid; align-content: center; } .tri { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 16px; } .st { display: grid; gap: 5px; } .st b { --c: var(--tl-warn); padding-left: 10px; border-left: 3px solid var(--c); font-size: 15px; line-height: 1.25; color: var(--tl-text); } .st .bad { --c: var(--tl-bad); } .fine { margin: 0; display: flex; align-items: center; gap: 10px; font-size: 14px; color: var(--tl-dim); } .fine svg { width: 16px; fill: none; stroke: var(--tl-acc-hi); stroke-width: 2; }
.col > .feed { min-height: 116px; } .is-foot .c { overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; } .feed :deep(.void-panel-b) { overflow-y: auto; } .crew { container-type: inline-size; } @container (max-width: 400px) { .mate { gap: 8px; padding-right: 8px; } .hr { min-width: 46px; font-size: 16px; } .hp { min-width: 40px; } .hp small { letter-spacing: 0.04em; } .mate .pic { width: 60px; } .who small { display: none; } } .ev { display: grid; grid-template-columns: 66px minmax(0, 1fr) auto; gap: 10px; padding: 8px 14px; border-bottom: 1px solid var(--tl-line-soft); line-height: 1.35; } .ev b { color: var(--tl-acc-hi); font-weight: 650; } .ev.warn b { color: var(--tl-warn); } .ev.alert b { color: var(--tl-bad); } .ev.warn { color: inherit; } .ev time { color: var(--tl-dim); }
.body { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; background: radial-gradient(ellipse 70% 50% at 50% 40%, color-mix(in srgb, var(--tl-acc) 20%, transparent), transparent); }
.body.dead :deep(.fig) { filter: grayscale(1) brightness(0.62) sepia(1) hue-rotate(-52deg) saturate(3.6); } .body.lost :deep(.fig) { filter: grayscale(1) brightness(0.62); }
.beat { --trace-bg: var(--tl-panel); display: flex; align-items: center; gap: 14px; height: 58px; } .beat p { margin: 0; flex: none; display: flex; align-items: center; gap: 8px; font-size: 38px; font-weight: 800; line-height: 1; color: color-mix(in srgb, var(--h) 72%, #fff); } .beat svg { width: 18px; fill: var(--h); } .beat.warn { --h: var(--tl-warn); } .beat.bad { --h: var(--tl-bad); } .trace { position: relative; flex: 1; min-width: 0; height: 100%; contain: strict; }
.rg { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 20px; margin-top: 10px; } .env { display: grid; grid-template-columns: repeat(auto-fit, minmax(118px, 1fr)); gap: 8px 14px; } .env small, .env b { display: block; line-height: 1.25; } .env b { font-size: 15px; }
@media (min-width: 768px) and (max-width: 1440px) { .d :deep(.hatch) { display: none; } .ev { grid-template-columns: minmax(0, 1fr) auto; } .ev b { display: none; } .ev.warn span { color: var(--tl-warn); } .ev.alert span { color: var(--tl-bad); } }
/*
 * One person or ship on the whole page. The wall's own box decides (never the window): wide, the camera stands whole at
 * 16:9 as the largest thing and nothing scrolls; upright, it takes the full width on top. A short box only makes the
 * picture smaller.
 */
@container focus (min-width: 700px) and (orientation: landscape) {
  .open:not(.blind) { display: grid; --under: max(190px, 27cqh); --camh: min(calc(100cqh - var(--under) - 8px), 36cqw); --camw: calc(var(--camh) * 16 / 9); overflow: hidden; }
  .open:not(.blind) .a { display: contents; } .open:not(.blind) .big { grid-area: cam; } .open:not(.blind) .job { grid-area: job; } .open:not(.blind) .crew { grid-area: crew; min-height: 0; overflow: hidden; }
  .is-foot:not(.blind) { grid-template: "cam cam fig" var(--camh) "vit sur feed" minmax(0, 1fr) / calc((var(--camw) - 8px) / 2) calc((var(--camw) - 8px) / 2) minmax(0, 1fr); }
  .is-foot:not(.blind):has(.job) { grid-template: "cam cam fig" var(--camh) "vit sur feed" minmax(0, 1fr) "vit job feed" auto / calc((var(--camw) - 8px) / 2) calc((var(--camw) - 8px) / 2) minmax(0, 1fr); }
  .is-foot:not(.blind) .b { grid-area: fig; } .is-foot:not(.blind) .c { display: contents; }
  .is-foot:not(.blind) .vitals { grid-area: vit; } .is-foot:not(.blind) .surr { grid-area: sur; } .is-foot:not(.blind) .c > .feed { grid-area: feed; min-height: 0; }
  .is-foot:not(.blind) .c > * { min-height: 0; overflow: hidden; }
  /* The ship's ring stands beside the camera with its state and fuel; crew, the leading panel and the events beneath. */
  .is-ship:not(.blind) { --under: max(230px, 36cqh); --low: 104px; --r1: calc(var(--camh) - var(--low) - 8px); grid-template: "cam cam ship ship" var(--r1) "cam cam gas gas" var(--low) "crew lead side side" minmax(0, 1fr) / calc((var(--camw) - 8px) * 0.45) calc((var(--camw) - 8px) * 0.55) minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship:not(.blind):has(.job) { grid-template: "cam cam ship ship" var(--r1) "cam cam gas gas" var(--low) "crew lead side side" minmax(0, 1fr) "job lead side side" auto / calc((var(--camw) - 8px) * 0.45) calc((var(--camw) - 8px) * 0.55) minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship.dry:not(.blind) { grid-template: "cam cam ship ship" var(--camh) "crew lead side side" minmax(0, 1fr) / calc((var(--camw) - 8px) * 0.45) calc((var(--camw) - 8px) * 0.55) minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship.dry:not(.blind):has(.job) { grid-template: "cam cam ship ship" var(--camh) "crew lead side side" minmax(0, 1fr) "job lead side side" auto / calc((var(--camw) - 8px) * 0.45) calc((var(--camw) - 8px) * 0.55) minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship:not(.blind) .b, .is-ship:not(.blind) .c { display: contents; } .is-ship:not(.blind) .vessel { grid-area: ship; min-height: 0; overflow: hidden; } .is-ship:not(.blind) .stat { grid-area: stat; } .is-ship:not(.blind) .gas { grid-area: gas; } .is-ship:not(.blind) .lead { grid-area: lead; min-height: 0; overflow: hidden; } .is-ship:not(.blind) .d { grid-area: side; }
  .is-ship:not(.blind) .col > .low { height: auto; min-height: 0; }
  /* what is said beneath the camera sits in the middle of its panel, larger where there is room */
  .is-foot:not(.blind) .vitals :deep(.void-panel-b), .is-foot:not(.blind) .surr :deep(.void-panel-b) { justify-content: center; }
  .is-foot:not(.blind) .beat { height: clamp(58px, 9cqh, 96px); } .is-foot:not(.blind) .beat p { font-size: clamp(38px, 6cqh, 64px); }
  .is-foot.blind { display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.5fr); }
  .is-foot.blind .a { grid-area: 1 / 1; } .is-foot.blind .b { grid-area: 2 / 1; } .is-foot.blind .c { grid-area: 1 / 2 / span 2; }
}
@container focus (min-width: 600px) and (orientation: portrait) {
  .open { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); overflow: hidden; }
  .open:not(.blind) .a { display: contents; } .open:not(.blind) .big { grid-area: cam; aspect-ratio: 16 / 9; min-height: 0; } .open:not(.blind) .job { grid-area: job; } .open:not(.blind) .crew { grid-area: crew; min-height: 0; overflow: hidden; }
  .is-foot:not(.blind) { grid-template: "cam cam" auto "fig side" minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.2fr); }
  .is-foot:not(.blind):has(.job) { grid-template: "cam cam" auto "job job" auto "fig side" minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.2fr); }
  .is-foot:not(.blind) .b { grid-area: fig; } .is-foot:not(.blind) .c { grid-area: side; }
  .is-ship:not(.blind) { grid-template: "cam cam" auto "ship lead" minmax(0, 1fr) "ship gas" 104px "crew side" minmax(0, 192px) / minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship:not(.blind):has(.job) { grid-template: "cam cam" auto "job job" auto "ship lead" minmax(0, 1fr) "ship gas" 104px "crew side" minmax(0, 192px) / minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship.dry:not(.blind) { grid-template: "cam cam" auto "ship lead" minmax(0, 1fr) "crew side" minmax(0, 192px) / minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship.dry:not(.blind):has(.job) { grid-template: "cam cam" auto "job job" auto "ship lead" minmax(0, 1fr) "crew side" minmax(0, 192px) / minmax(0, 1fr) minmax(0, 1fr); }
  .is-ship:not(.blind) .b, .is-ship:not(.blind) .c { display: contents; } .is-ship:not(.blind) .vessel { grid-area: ship; min-height: 0; overflow: hidden; } .is-ship:not(.blind) .stat { grid-area: stat; } .is-ship:not(.blind) .gas { grid-area: gas; } .is-ship:not(.blind) .lead { grid-area: lead; min-height: 0; overflow: hidden; } .is-ship:not(.blind) .d { grid-area: side; }
  /* the camera gives up some height where the Flight panel under it would be too low to be read */
  .is-ship:not(.blind):not(.dry) .big { width: 100%; max-height: max(180px, calc(100cqh - 610px)); }
  .is-ship:not(.blind) .col > .low { height: auto; min-height: 0; }
  .is-foot.blind { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.2fr); } .is-foot.blind .a { grid-area: 1 / 1 / auto / span 2; } .is-foot.blind .b { grid-area: 2 / 1; } .is-foot.blind .c { grid-area: 2 / 2; }
  .is-ship.blind { grid-template-rows: minmax(0, 1.3fr) minmax(0, 1fr); } .is-ship.blind .a { grid-area: 1 / 1 / span 2; } .is-ship.blind .b { grid-area: 1 / 2; } .is-ship.blind .c { grid-area: 2 / 2; }
}
/* the sides only where the ring keeps its room beside them */
@container vb (max-height: 339px) { .sides { display: none; } }
/* low and wide: the ring at the left over the whole height, the numbers beside it */
/* the ring is placed in the body: the body is the box asked about below, so it can't be told that from in there */
.vessel :deep(.void-panel-b) { position: relative; }
@container vb (max-height: 259px) and (min-width: 300px) {
  /* the ring grows with the room; the bars and cells stand in the middle beside it */
  .vessel .dial { position: absolute; left: 6px; top: 4px; bottom: 6px; width: clamp(148px, 38cqw, 260px); margin: 0; min-height: 0; }
  .vessel .hs, .vessel .cells { margin-left: calc(clamp(148px, 38cqw, 260px) + 2px); }
  .vessel .hs { margin-top: auto; } .vessel .cells { margin-bottom: auto; } .vessel .hs { grid-template-columns: minmax(0, 1fr); gap: 4px; }
  .vessel .cells { grid-auto-flow: row; grid-template-columns: repeat(2, minmax(0, 1fr)); } .vessel .cells small i { display: none; }
}
@container (max-width: 119px) or (max-height: 119px) { .dial :deep(.arm), .dial :deep(.labels), .dial :deep(.hdg) { display: none; } }
/* yourself without a camera: one line */
.col > .big.line, .blind .col > .big.line { flex: none; height: auto; display: flex; align-items: center; gap: 12px; border: 0; aspect-ratio: auto; } .line .tools { position: static; flex: none; } .line .x { background: var(--tl-raise); } .me { min-width: 0; margin: 0; display: flex; align-items: baseline; gap: 8px; } .me b { font-size: 17px; }
.lead.slot { display: flex; } .lead.slot > :deep(*) { flex: 1; min-width: 0; min-height: 0; }
.full .d { overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
/* a small picture: NO SIGNAL under the name and the buttons */
.full.blind .named :deep(.name) { top: auto; bottom: 6px; max-width: 55%; } .full.blind .named :deep(.none) { place-content: end; padding: 0 12px 10px 0; }
.full.blind .a { overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; } .full .col > .low.gas { height: auto; min-height: 0; }
/* the maker's name whole, or none */
.vessel { container: vessel / inline-size; } @container vessel (max-width: 300px) { .maker :deep(.tag) { display: none; } } @container vessel (max-width: 430px) { .maker.long :deep(.tag) { display: none; } }
/* a narrow Fuel panel: decoys and noise would be cut in its header, so they stand under the bars */
.cnt { display: none; margin: 8px 0 0; font-size: 11px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
@container gas (max-width: 239px) { .gas :deep(header .tag) { display: none; } .cnt { display: block; } }
.gas { container: gas / inline-size; } @container gas (max-width: 329px) { .full .gas .tri { grid-auto-flow: row; gap: 3px; } }
/* The crew's names stay readable: the words of health and oxygen go first, then the picture narrows, then the state takes the seat's line */
.who { min-width: 6.5em; } .under { display: none; font-style: normal; font-weight: 800; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-bad); } .under.lost { color: var(--tl-dim); }
@container (max-width: 520px) { .mate > em { display: none; } .who .under { display: block; } .who.said small { display: none; } }
/* the crew list: hearts, health and oxygen each in a column of their own, and four people in a low box */
.mate { display: grid; grid-template-columns: var(--pic) minmax(0, 1fr) auto 68px 82px 82px; column-gap: 14px; flex: 0 1 52px; min-height: 40px; height: 52px; --pic: 92px; }
.mate > * { grid-row: 1; min-width: 0; } .mate .pic { grid-column: 1; width: auto; height: 100%; min-height: 0; margin-left: -14px; } .mate .who { grid-column: 2; min-width: 0; } .mate > em { grid-column: 3; } .mate .hr { grid-column: 4; min-width: 0; } .mate .hp.h { grid-column: 5; } .mate .hp.o { grid-column: 6; }
@container (max-width: 520px) {
  .mate { grid-template-columns: var(--pic) minmax(0, 1fr) 52px 66px 66px; column-gap: 8px; padding-right: 8px; --pic: 78px; }
  .mate .hr { grid-column: 3; font-size: 16px; gap: 4px; } .mate .hp.h { grid-column: 4; } .mate .hp.o { grid-column: 5; } .mate .hp :deep(.w) { display: none; }
}
@container (max-width: 399px) {
  .mate { grid-template-columns: var(--pic) minmax(0, 1fr) 34px 52px 52px; column-gap: 6px !important; padding: 0 4px; --pic: 46px; }
  .mate .pic { width: auto; margin-left: -4px; } .mate .hr { font-size: 14px; gap: 2px; } .mate .hr svg { width: 12px; } .mate .hp { --vm-size: 11px; --vm-font: 13px; } .mate .hp :deep(.vm) { column-gap: 2px; }
}
/* a narrow crew list: the name over the readings, never cut to a letter */
.crew { container-type: inline-size; }
.hp { --vm-size: 14px; --vm-font: 15px; } .cells small i { font-style: normal; }
/* a narrow list: one row each, icons for the words */
@container (max-width: 300px) { .mate { min-height: 48px; gap: 4px; padding: 0 4px; } .mate .pic { flex: none; width: 46px; margin-left: -4px; } .mate .who { flex: 1; } .mate .hr { gap: 2px; } .mate { column-gap: 3px !important; } .hp { min-width: 0; } .hp { --vm-font: 13px; --vm-size: 11px; } .hp :deep(.w) { display: none; } .hp :deep(.vm) { column-gap: 3px; } .hp :deep(.ic) { grid-row: auto; } .hr { min-width: 0; font-size: 14px; } .who { min-width: 0; } .who b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .mate .who small { display: block; font-size: 9px; letter-spacing: 0.08em; } }
/* narrower still: no room for a picture, names and hearts stay */
@container (max-width: 259px) { .mate { --pic: 0px; padding-left: 10px; } .mate .pic { visibility: hidden; width: 0; margin: 0; } .mate .hr svg { display: none; } }
/* the name on a line of its own, the three readings under it */
@container (max-width: 219px) { .mate { grid-template: auto auto / 44px minmax(0, 1fr) minmax(0, 1fr); align-content: center; row-gap: 2px; padding: 0 10px; } .mate .who { grid-area: 1 / 1 / 2 / -1; display: flex; align-items: baseline; gap: 6px; } .mate .who small { display: none; } .mate .who .under { display: block; flex: none; } .mate .hr { grid-area: 2 / 1; } .mate .hp.h { grid-area: 2 / 2; } .mate .hp.o { grid-area: 2 / 3; } }
/* one cell left: it takes the row */
.full .vessel .cells { grid-auto-flow: column; grid-template-columns: none; }
/* what doesn't fit the crew's box scrolls, nobody drops off it */
.crew :deep(.void-panel-b) { flex: 1; min-height: 0; overflow-y: auto; }
/* whole lines only: where the crew's box has its own height, the lines share it, from 40 to 52 each */
@container focus (min-width: 600px) {
  .is-ship:not(.blind) .crew { container: crewbox / size; }
  .is-ship:not(.blind) .mate { flex: none; min-height: 0; height: max(40px, calc((100cqh - 32px) / round(up, tan(atan2(100cqh - 32px, 52px)), 1))); }
}
/* little height and a contract: it stands on the right over the events, so the ship keeps its height and the crew its lines */
@container focus (min-width: 700px) and (max-height: 760px) and (orientation: landscape) {
  .open.is-ship:not(.blind):has(.job) { grid-template-areas: "cam cam ship ship" "cam cam gas gas" "crew lead job job" "crew lead side side"; grid-template-rows: var(--r1) var(--low) auto minmax(0, 1fr); }
  .open.is-ship.dry:not(.blind):has(.job) { grid-template-areas: "cam cam ship ship" "crew lead job job" "crew lead side side"; grid-template-rows: var(--camh) auto minmax(0, 1fr); }
  .is-ship .job :deep(.void-panel-b) { padding-block: 6px; gap: 0; } .is-ship .job :deep(.void-panel-b > *) { min-width: 0; max-width: 100%; }
  .is-ship .d > :not(.feed) :deep(.void-panel-b) { padding-block: 4px; } .is-ship .job .pl { min-width: 0; width: 100%; } .is-ship .job .pl small { display: block; } .is-ship .d > .feed { min-height: 0; } .is-ship .job .pl b { font-size: 14px; } .is-ship .job .pl b, .is-ship .job .pl small { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
}
/* thin and ours: with the standard properties set, Chromium draws the system's arrows instead */
.feed :deep(.void-panel-b)::-webkit-scrollbar, .crew :deep(.void-panel-b)::-webkit-scrollbar { width: 4px; }
.feed :deep(.void-panel-b)::-webkit-scrollbar-thumb, .crew :deep(.void-panel-b)::-webkit-scrollbar-thumb { background: var(--tl-faint); }
/* little height: the fixed rows give way first */
@container focus (min-width: 600px) and (max-height: 760px) {
  .col > .low { height: 86px; } .low :deep(.void-panel-b) { padding-block: 4px; }
  .blind .col > .big { height: 104px; }
  .vessel :deep(.void-panel-b) { padding: 4px 8px 6px; gap: 4px; } .dial { margin-bottom: 0; }
}
@media (min-width: 768px) {
  @container focus (max-width: 599px) {
    .col > .crew:last-child, .col > .feed:last-child { flex-grow: 1; } .is-foot .a { grid-column: 1 / -1; } .is-foot .big { aspect-ratio: 16 / 9; } .is-foot.blind .col > .big { aspect-ratio: auto; } .is-foot .c { overflow: visible; }
    .open { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: max-content; align-content: start; overflow-y: auto; }
    .col > *, .col > .grow, .col > .big { flex: none; } .big { aspect-ratio: 4 / 3; } .blind .col > .big { aspect-ratio: auto; height: 180px; }
    .vessel :deep(.void-panel-b) { container-type: normal; }
    .lead { height: 420px; } .dial { flex: none; height: 290px; } .body { flex: none; height: 420px; } .col > .feed { max-height: 380px; }
  }
}
@media (max-width: 767px) {
  .open { flex: none; flex-direction: column; } .col { display: contents; } .col > * { flex: none !important; }
  .col > * { order: 5; } .lead { height: 400px; } .big { aspect-ratio: 16 / 9; }
  .col > .big { order: 0; } .col > .vessel { order: 2; } .col > .crew { order: 3; } .col > .lead { order: 4; }
  .col > .vitals { order: 1; }
  .vessel :deep(.void-panel-b) { container-type: normal; }
  .dial { height: 270px; flex: none; container-type: inline-size; } .dial > * { width: min(100cqw, 270px); } .body { flex: none; height: 340px; }
}
/* a list of a few lines: the vitals grow, so that the column ends with the gear's */
.is-foot.few .c > .vitals { flex: 1 1 auto; } .is-foot.few .vitals :deep(.void-panel-b) { flex: 1; min-height: 0; justify-content: space-evenly; } .is-foot.few .c > .feed { flex: 0 0 auto; min-height: 116px; }
.rg > :only-child { grid-column: 1 / -1; }
/* no vitals shared: the gear gets more of the width */
.is-foot.novit:not(.only) .b { flex-grow: 1.5; }
@container focus (min-width: 700px) and (orientation: landscape) {
  .is-foot.blind.novit:not(.only):not(.solo) { grid-template-columns: minmax(0, 1.5fr) minmax(0, 1fr); }
  /* nothing shared but where they are: the gear over the whole page */
  .is-foot.blind.only:not(.solo) { grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr); }
  .is-foot.blind.only:not(.solo) .a { grid-area: 1 / 1; } .is-foot.blind.only:not(.solo) .b { grid-area: 2 / 1; } .is-foot.blind.only:not(.solo) .c { grid-area: 3 / 1; }
  .is-foot.blind.few:not(.solo) .beat { flex: 1; height: auto; min-height: 58px; max-height: 150px; }
}
@container focus (min-width: 700px) and (min-height: 760px) and (orientation: landscape) {
  .is-foot.roomy.blind .dials { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 16px; justify-items: center; --vm-size: clamp(96px, 16cqh, 170px); } .is-foot.roomy.blind .rg { display: none; }
  .is-foot.blind.few .dials { display: grid; grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); gap: 16px; justify-items: center; --vm-size: clamp(96px, 14cqh, 150px); } .is-foot.blind.few .rg { display: none; }
}
@container focus (min-width: 600px) and (min-height: 900px) and (orientation: portrait) {
  .is-foot.blind.few .dials { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; justify-items: center; --vm-size: clamp(96px, 11cqh, 140px); } .is-foot.blind.few .rg { display: none; } .is-foot.blind.few .beat { height: 96px; }
}
/* a short list in the left column: as high as its lines */
.short :deep(.lead) { flex: none; container-type: inline-size; }
/* nothing that lists: the picture takes the height that is left, not an empty Place */
.open.is-ship.blind.nofeed .a { flex-grow: 0.8; } .is-ship.blind.nofeed .a > :last-child:not(.big) { flex-grow: 0; } .is-ship.blind.nofeed .col > .big { flex: 0 1 auto; height: auto; min-height: 104px; aspect-ratio: 16 / 9; } .is-ship.blind.nofeed .a > .crew { flex: 1 1 auto; }
/* one person on foot */
.col > .big.strip { flex: none; height: 44px; display: flex; align-items: stretch; gap: 0; border: 0; aspect-ratio: auto; background: #1b1b20; }
.strip .x { min-height: 44px; background: var(--tl-raise); flex: none; } .strip .nm { align-self: center; min-width: 0; padding: 0 12px; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .strip > .cam { flex: 1 0 130px; }
.dials { display: none; }
.is-foot.solo .a { flex: 1; justify-content: center; } .open.is-foot.solo .col > .big { flex: none; aspect-ratio: 16 / 9; width: min(100%, calc((100cqh) * 16 / 9)); align-self: center; }
@container focus (min-width: 700px) and (orientation: landscape) {
  .is-foot.blind:not(.solo) { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.2fr); }
  .is-foot.blind:not(.solo) .a { grid-area: 1 / 1 / auto / span 2; } .is-foot.blind:not(.solo) .b { grid-area: 2 / 1; } .is-foot.blind:not(.solo) .c { grid-area: 2 / 2; }
  /* nothing that lists: the vitals in rings, down to Location at the foot */
  .is-foot.roomy.blind .vitals { flex: 1; min-height: 0; } .is-foot.roomy.blind .vitals :deep(.void-panel-b) { flex: 1; min-height: 0; justify-content: space-evenly; }
  .is-foot.roomy.blind .beat { height: clamp(58px, 12cqh, 120px); } .is-foot.roomy.blind .beat p { font-size: clamp(38px, 7cqh, 72px); }
}
@container focus (min-width: 600px) and (orientation: portrait) {
  .is-foot.blind:not(.solo) { grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) minmax(0, 1.1fr); }
  .is-foot.blind:not(.solo) .a { grid-area: 1 / 1 / auto / span 2; } .is-foot.blind:not(.solo) .b { grid-area: 2 / 1; } .is-foot.blind:not(.solo) .c { grid-area: 2 / 2; }
  /* nothing that lists: the gear over the whole width, vitals and location side by side under it, equally high */
  .is-foot.blind.roomy:not(.solo) { grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr); }
  .is-foot.blind.roomy:not(.solo) .a { grid-area: 1 / 1; } .is-foot.blind.roomy:not(.solo) .b { grid-area: 2 / 1; }
  .is-foot.blind.roomy:not(.solo) .c { grid-area: 3 / 1; flex-direction: row; align-items: stretch; } .is-foot.blind.roomy:not(.solo) .c > * { flex: 1 1 0; }
}
/*
 * Somebody on foot: figure and vitals are always neighbours, the vitals under the figure where the page allows it.
 * With a camera in a wide page: the picture and what is around them on the left, gear and vitals on the right.
 */
@container focus (min-width: 900px) and (orientation: landscape) {
  .open.is-foot:not(.blind) { --under: max(200px, 30cqh); --vit: clamp(150px, 27cqh, 190px); --camh: min(calc(100cqh - var(--under) - 8px), calc((100cqw - 388px) * 9 / 16)); grid-template: "cam cam fig" var(--camh) "sur feed fig" minmax(0, 1fr) "sur feed vit" var(--vit) / calc((var(--camw) - 8px) / 2) calc((var(--camw) - 8px) / 2) minmax(0, 1fr); }
  .open.is-foot:not(.blind):has(.job) { grid-template: "cam cam fig" var(--camh) "job feed fig" auto "sur feed fig" minmax(0, 1fr) "sur feed vit" var(--vit) / calc((var(--camw) - 8px) / 2) calc((var(--camw) - 8px) / 2) minmax(0, 1fr); }
  .open.is-foot.nofeed:not(.blind) .surr { grid-column: 1 / span 2; }
  .open.is-foot.novit:not(.blind) .b { grid-row: 1 / -1; }
  .open.is-foot:not(.blind) .vitals :deep(.void-panel-b) { padding-block: 6px; justify-content: space-evenly; }
  .open.is-foot:not(.blind) .vitals .beat { height: clamp(44px, 7cqh, 64px); } .open.is-foot:not(.blind) .vitals .beat p { font-size: clamp(32px, 4.5cqh, 44px); }
  .open.is-foot:not(.blind) .vitals .rg { display: grid; margin-top: 0; gap: 8px 20px; } .open.is-foot:not(.blind) .vitals .dials { display: none; }
}
@container focus (min-width: 600px) and (orientation: portrait) {
  .open.is-foot:not(.blind) { grid-template: "cam cam" auto "fig sur" auto "fig feed" minmax(0, 1fr) "vit feed" auto / minmax(0, 1fr) minmax(0, 1.2fr); }
  .open.is-foot:not(.blind):has(.job) { grid-template: "cam cam" auto "fig sur" auto "fig job" auto "fig feed" minmax(0, 1fr) "vit feed" auto / minmax(0, 1fr) minmax(0, 1.2fr); }
  .open.is-foot:not(.blind) .c { display: contents; }
  .open.is-foot:not(.blind) .b { grid-area: fig; min-height: 0; } .open.is-foot:not(.blind) .vitals { grid-area: vit; } .open.is-foot:not(.blind) .surr { grid-area: sur; } .open.is-foot:not(.blind) .c > .feed { grid-area: feed; min-height: 0; }
  .open.is-foot.novit:not(.blind) .b { grid-row: 2 / -1; }
  .open.is-foot:not(.blind) .vitals .dials { display: none; } .open.is-foot:not(.blind) .vitals .rg { display: grid; }
}
/* no camera: the same, when there is something for the other column and the page is high enough */
@container focus (min-width: 600px) and (min-height: 610px) {
  .open.is-foot.blind.stack:not(.solo):not(.roomy) { grid-template: "top top" auto "fig sur" auto "fig job" auto "fig feed" minmax(0, 1fr) "vit feed" auto / minmax(0, 1fr) minmax(0, 1.2fr); }
  .open.is-foot.blind.stack:not(.solo):not(.roomy) .c { display: contents; }
  .open.is-foot.blind.stack:not(.solo):not(.roomy) .a { grid-area: top; } .open.is-foot.blind.stack:not(.solo):not(.roomy) .b { grid-area: fig; min-height: 0; }
  .open.is-foot.blind.stack:not(.solo):not(.roomy) .vitals { grid-area: vit; } .open.is-foot.blind.stack:not(.solo):not(.roomy) .surr { grid-area: sur; }
  .open.is-foot.blind.stack:not(.solo):not(.roomy) .job { grid-area: job; } .open.is-foot.blind.stack:not(.solo):not(.roomy) .c > .feed { grid-area: feed; min-height: 0; }
  .open.is-foot.blind.stack.novit:not(.solo) .b { grid-row: 2 / -1; }
}
/* little height and a contract aboard: one line for the place, and the events get three */
@container focus (min-width: 700px) and (max-height: 760px) and (orientation: landscape) {
  .open.is-ship:not(.blind):has(.job) { --under: max(280px, 40cqh); }
  .is-ship .d > :not(.feed) .pl { display: flex; align-items: baseline; gap: 10px; }
}
/* inside the column only the events scroll: they take what is left */
@container focus (min-width: 700px) and (max-height: 760px) and (orientation: landscape) {
  .open.is-foot.blind .c { overflow: hidden; } .open.is-foot.blind .c > .feed { flex: 1 1 0; min-height: 62px; }
  .open.is-foot.blind .vitals .beat { height: 44px; } .open.is-foot.blind .surr :deep(.void-panel-b), .open.is-foot.blind .vitals :deep(.void-panel-b) { padding-block: 6px; }
}
/* Location starts at the top, like every panel */
.open.is-foot:not(.blind) .surr :deep(.void-panel-b) { justify-content: flex-start; }
/* little height: Location gives way first, its values in one row */
@container focus (min-width: 700px) and (max-height: 760px) and (orientation: landscape) {
  .open.is-foot.blind .surr .line + .env { margin-top: 4px; }
  .open.is-foot.blind .surr .env { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 4px 8px; } .open.is-foot.blind .surr .env small, .open.is-foot.blind .surr .env b { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; } .open.is-foot.blind .surr .env b { font-size: 13px; }
  .open.is-foot.blind .c > * { flex-shrink: 0; } .open.is-foot.blind .c > .feed { flex-shrink: 1; }
}
/* narrower than the values need, Gravity and Pressure leave */
.surr { container: where / inline-size; }
@container where (max-width: 419px) { .open.is-foot.blind .env > :nth-child(n + 4) { display: none; } }
/* a big crew: all of them stand, the camera gives up the height for it */
@container focus (min-width: 600px) and (orientation: portrait) {
  .open.is-ship.many:not(.blind) .big { aspect-ratio: auto; height: calc(56.25cqw - (var(--crew) - 192px)); min-height: 240px; }
  .open.is-ship.many:not(.blind) { grid-template-rows: auto minmax(0, 1fr) 104px minmax(0, var(--crew)); }
  .open.is-ship.many.dry:not(.blind) { grid-template-rows: auto minmax(0, 1fr) minmax(0, var(--crew)); }
  .open.is-ship.many:not(.blind):has(.job) { grid-template-rows: auto auto minmax(0, 1fr) 104px minmax(0, var(--crew)); }
  .open.is-ship.many.dry:not(.blind):has(.job) { grid-template-rows: auto auto minmax(0, 1fr) minmax(0, var(--crew)); }
}
@container focus (min-width: 900px) and (max-height: 760px) and (orientation: landscape) { .open.is-foot:not(.blind) .vitals :deep(.void-panel-b) { padding-bottom: 8px; } }
/* one aboard: no crew to list, what stands beside it takes its place */
@container focus (min-width: 700px) and (orientation: landscape) { .open.open.is-ship.one:not(.blind) .lead { grid-column: 1 / 3; } }
/* one aboard, upright: the ship takes the crew's room too */
@container focus (min-width: 600px) and (orientation: portrait) { .open.open.is-ship.one:not(.blind) .vessel { grid-row: ship-start / crew-end; } }
/*
 * A low, wide page: the ship gets its room first, the whole height of the camera beside it. Crew, Flight, fuel and what
 * happened share what is left beneath.
 */
@container focus (min-width: 700px) and (max-height: 499px) and (orientation: landscape) {
  .open.open.is-ship:not(.blind) { --under: 200px; --col: minmax(0, 1fr); grid-template: "cam cam ship ship" var(--camh) "crew gas lead side" minmax(0, 1fr) / 180px calc(var(--camw) - 188px) var(--col) var(--col); }
  .open.open.is-ship.dry:not(.blind) { grid-template-areas: "cam cam ship ship" "crew lead lead side"; }
  .open.open.is-ship:not(.blind):has(.job) { grid-template: "cam cam ship ship" var(--camh) "crew gas lead job" auto "crew gas lead side" minmax(0, 1fr) / 180px calc(var(--camw) - 188px) var(--col) var(--col); }
  .open.open.is-ship.dry:not(.blind):has(.job) { grid-template-areas: "cam cam ship ship" "crew lead lead job" "crew lead lead side"; }
  .open.open.is-ship:not(.blind) .gas .tri { grid-auto-flow: row; gap: 6px; }
  .open.open.is-ship:not(.blind) .d > .feed { min-height: 0; }
  /* one aboard: fuel takes the crew's place, Flight keeps its own */
  .open.open.open.is-ship.one:not(.blind) .lead { grid-column: lead; }
  .open.open.open.is-ship.one:not(.blind) .gas { grid-column: 1 / 3; }
  .open.open.open.is-ship.one.dry:not(.blind) .lead { grid-column: 1 / 4; }
}

/* the heart never shrinks, three digits have their room; in a narrow list the picture gives way before a name is cut */
.mate .hr svg { flex: none; }
@container (min-width: 260px) and (max-width: 399px) { .mate { grid-template-columns: minmax(0, var(--pic)) minmax(5.6em, 1fr) 42px 52px 52px; } .mate .pic { width: 100%; margin-left: 0; overflow: hidden; } }
@container (min-width: 220px) and (max-width: 259px) { .mate { grid-template-columns: 0 minmax(0, 1fr) 28px 50px 46px; column-gap: 3px !important; padding: 0 4px 0 8px; } }
</style>
