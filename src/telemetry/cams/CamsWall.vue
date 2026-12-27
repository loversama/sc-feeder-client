<script setup lang="ts">
/**
 * Body cams: everybody in a party or an org at once, a panel per person and per ship. One of them opened shows
 * everything that person shares. Places never change while people stay; trouble shows in the panel's header.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import CamsOpen from './CamsOpen.vue';
import CamsPerson from './CamsPerson.vue';
import CamsShip from './CamsShip.vue';
import PersonPanel from '../people/PersonPanel.vue';
import ShipPanel from '../people/ShipPanel.vue';
import type { Speeds } from '../people/flight-of';
import { useWallClock } from './rules/clock';
import type { Note } from './rules/note';
import { backStep } from './rules/back';
import { camOrder, type Cam } from './rules/cams';
import { hasCard } from './rules/lens';
import { keepPlaces, spoken, TOP } from './rules/room';
import type { Contract } from './rules/feed';
import type { Spot } from './rules/places';
import type { Tile } from './rules/tiles';
import type { BoardEvent } from '../../../shared/telemetry/live-model';
import type { Doing, Trend, Trip } from './rules/ship-trip';

/** The time comes from the page: it calls `provideWallClock`. `cams`, `trips` and `doing` are reactive maps. */
const props = withDefaults(defineProps<{ tiles: Tile[]; cams: Map<string, Cam>; trips: Map<string, Trip>; doing: Map<string, Doing>; detail: { events: BoardEvent[]; trend: Trend | null; spot: Spot | null; contract?: Contract | null }; live?: boolean; offered?: boolean; tabs: Array<{ key: string; label: string }>; tab: string; /** The tabs that are marked, where several can be; else `tab`. */ on?: string[]; picked?: string; /** Open this player, by name, as soon as they are here: a link from another page asked for them. */ player?: string; /** What the way back to that page is called; without it Back shows everybody. */ from?: string; /** The room is known: who is not in it now is not here. */ ready?: boolean; /** The helmet cam look as the host remembers it. */ effect?: boolean; /** About your own camera: who is watching you. */ self?: string; selfLive?: boolean; /** Place and last event, by person. */ notes?: Map<string, Note>; /** Speed over the last two minutes, by tile. */ speeds?: Map<string, Speeds> }>(), { notes: () => new Map(), speeds: undefined, self: '', selfLive: false, live: false, offered: false, picked: undefined, player: undefined, from: undefined, ready: false, effect: undefined, on: undefined });
const emit = defineEmits<{ tab: [key: string]; live: [on: boolean]; show: [ids: string[], picked: string | null]; /** Back to the page the link came from. */ leave: []; /** The viewer switched the helmet cam look: the host remembers it. */ effect: [on: boolean] }>();

const root = ref<HTMLElement | null>(null);
/** For the ages the panels show. */
const now = ref(Date.now());
onBeforeUnmount(useWallClock().look((t) => t - now.value > 4900 && (now.value = t)));
watch(() => props.tiles, () => (now.value = Date.now()));
/** Newcomers join at the end: ships before people, each by name. */
const order = ref<string[]>([]);
watch(() => props.tiles, (now) => {
  const next = keepPlaces(order.value, now.map((t) => ({ id: t.id, name: t.mates[0].row.name, first: !!t.ship })));
  if (next.join('\n') !== order.value.join('\n')) order.value = next;
}, { immediate: true });

/** Who is opened: a person, also in a ship. */
const pickedId = ref<string | null>(props.picked ?? null);
const phone = ref(false);
/** The cams a ship panel has room for. */
const PER_SHIP = 4;
const list = computed(() => {
  const by = new Map(props.tiles.map((t) => [t.id, t]));
  return order.value.flatMap((id) => by.get(id) ?? []);
});
const cams = computed(() => new Set([...props.cams.keys()]));
const wallEl = ref<HTMLElement | null>(null);
const space = ref({ w: 0, h: 0 });
const crewed = (t: Tile) => !!t.ship && t.mates.length > 1;
/**
 * The wall by head count: two are halves, up to four 2 x 2, up to nine three across, then four. A ship with its crew
 * has a row to itself. In an upright box there are at most two across. More than TOP stand in a low row.
 */
const columns = ref(1);
const rows = computed(() => {
  const top = list.value.slice(0, TOP);
  const n = top.length;
  const upright = space.value.h > space.value.w;
  // beside a ship's own row, up to four people stand in one row where each still has room: no one left alone under it
  const singles = top.filter((t) => !crewed(t)).length;
  const inOne = !upright && singles < n && singles >= 2 && singles <= 4 && space.value.w / singles >= 290;
  const across = inOne ? singles : upright ? (n <= 2 ? 1 : 2) : n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
  const out: Tile[][] = [];
  columns.value = across;
  let open: Tile[] | null = null;
  for (const t of top) {
    if (crewed(t)) out.push([t]);
    else if (open && open.length < across) open.push(t);
    else out.push((open = [t]));
  }
  return out;
});
const low = computed(() => list.value.slice(TOP));
/** A ship with its crew is only as high as its pictures need; what that saves goes to the others. */
function vesselStyle(r: Tile[]) {
  const t = r[0];
  if (!crewed(t) || rows.value.length < 2) return undefined;
  const { w, h } = space.value;
  // one ship over one row of people: it leaves them room for their figure, so that the page is full and does not scroll
  const under = rows.value.length === 2 && rows.value[1].length > 1 && !crewed(rows.value[1][0]) ? Math.max(300, h - 328) : h;
  const high = Math.round(Math.min(Math.max(280, ((w * 0.74) / Math.min(4, t.mates.length)) * 0.5625 + 215), h * 0.62, under));
  return { flex: `0 0 ${high}px` };
}
/** A panel left over keeps the width of its column; in two columns it may take the row. */
const stretch = computed(() => columns.value === 2 && [3, 5].includes(list.value.length));
const ro = typeof window !== 'undefined' ? new ResizeObserver(([e]) => (space.value = { w: e.contentRect.width, h: e.contentRect.height })) : null;
watch(wallEl, (el) => {
  ro?.disconnect();
  if (el) ro?.observe(el);
});

const alone = computed(() => list.value.length === 1);
const opened = computed(() => list.value.find((t) => t.mates.some((m) => m.row.id === pickedId.value)) ?? (alone.value && !pickedId.value ? list.value[0] : null));
/** Whoever was opened, by name: they may leave while we look. */
const pickedName = ref('');
watch(opened, (t) => {
  const m = t?.mates.find((x) => x.row.id === pickedId.value);
  if (m) pickedName.value = m.row.name;
});
/** Asked for by a link, until they were opened or the viewer went on to everybody. */
const asked = ref('');
watch(() => props.player, (name) => (asked.value = name?.trim() ?? ''), { immediate: true });
const linked = ref('');
watch([asked, list], () => {
  const name = asked.value.toLowerCase();
  const m = name ? list.value.flatMap((t) => t.mates).find((x) => x.row.name.toLowerCase() === name) : null;
  if (!m) return;
  pickedId.value = linked.value = m.row.id;
  asked.value = '';
}, { immediate: true });
const left = computed(() => (!!pickedId.value && !opened.value && !!pickedName.value) || (!!asked.value && props.ready));
const missing = computed(() => (asked.value ? `${asked.value} is not here right now` : `${pickedName.value} is no longer here`));
/** The person the link asked for goes back to where the link was. */
const home = computed(() => (props.from && (asked.value || (linked.value && linked.value === pickedId.value)) ? props.from : ''));
const who = computed(() => opened.value?.mates.find((m) => m.row.id === pickedId.value) ?? opened.value?.mates[0] ?? null);

// --- cams ---
/** Everybody on screen with room for a picture. The low row has none. */
const withCam = computed(() => {
  const tiles = opened.value ? [] : rows.value.flat();
  const people = [...(who.value ? [who.value, ...opened.value!.mates.filter((m) => m !== who.value)] : []), ...tiles.flatMap((t) => t.mates.slice(0, PER_SHIP))];
  return camOrder(people.map((m) => m.person), who.value?.row.id ?? null);
});
watch(() => [props.tab, who.value?.row.id ?? '', ...withCam.value].join('\n'), () => emit('show', withCam.value, who.value?.row.id ?? null), { immediate: true });
/** The helmet cam look: on where a graphics card draws it, the viewer's own choice is remembered. */
/** The viewer's own choice; without one the host's, and without that the look is on only with a graphics card. */
const chosen = ref<boolean | null>(null);
const effect = computed(() => chosen.value ?? props.effect ?? hasCard());
function setEffect() {
  chosen.value = !effect.value;
  emit('effect', chosen.value);
}
/** One function for every panel: a new one per draw would draw them all again. */
const pick = (id: string) => {
  pickedId.value = id;
  if (!alone.value) step?.open();
};
let step: ReturnType<typeof backStep> | undefined;
const back = () => (home.value ? emit('leave') : everybody());
const everybody = () => {
  asked.value = linked.value = '';
  step?.back();
};
watch(pickedId, (id) => id && phone.value && root.value?.scrollTo({ top: 0 }));
watch(() => props.tab, () => {
  pickedId.value = null;
  pickedName.value = linked.value = '';
  order.value = [];
});

/** Somebody just went down: the others step back for a moment. Not for what was so when the wall opened. */
const hush = ref(false);
let hushTimer: ReturnType<typeof setTimeout> | undefined;
const out = (t: { state: string }) => t.state === 'down' || t.state === 'dead';
const states = (tiles: Tile[]) => new Map(tiles.flatMap((t) => t.mates.map((m) => [m.row.id, m.person] as const)));
watch(() => props.tiles, (now, was) => {
  const before = states(was ?? []);
  if (![...states(now)].some(([id, p]) => out(p) && before.has(id) && !out(before.get(id)!))) return;
  hush.value = true;
  clearTimeout(hushTimer);
  hushTimer = setTimeout(() => (hush.value = false), 4000);
});
const say = (t: Tile) => (t.ship ? `${t.ship.name}, ${t.mates.map((m) => m.row.name).join(', ')}` : spoken(t.mates[0].person));

const full = ref(false);
const canFull = ref(false);
const setFull = () => (document.fullscreenElement ? document.exitFullscreen() : root.value?.requestFullscreen())?.catch(() => undefined);
const onFull = () => (full.value = !!document.fullscreenElement);
function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement)?.closest?.('input, textarea, select, [contenteditable]')) return;
  if (e.key === 'Escape') (home.value || (pickedId.value && !alone.value)) && back();
  else if (/^[1-9]$/.test(e.key) && list.value[Number(e.key) - 1]) pick(list.value[Number(e.key) - 1].mates[0].row.id);
}
let narrow: MediaQueryList | undefined;
const onNarrow = () => (phone.value = !!narrow?.matches);
onMounted(() => {
  step = backStep(() => (pickedId.value = null));
  narrow = window.matchMedia('(max-width: 767px)');
  narrow.addEventListener('change', onNarrow);
  onNarrow();
  canFull.value = !!document.fullscreenEnabled;
  document.addEventListener('fullscreenchange', onFull);
  window.addEventListener('keydown', onKey);
});
onBeforeUnmount(() => {
  step?.stop();
  ro?.disconnect();
  clearTimeout(hushTimer);
  narrow?.removeEventListener('change', onNarrow);
  document.removeEventListener('fullscreenchange', onFull);
  window.removeEventListener('keydown', onKey);
});
</script>

<template>
  <section ref="root" class="wallpage" :class="{ hush, phone, alarm: list.some(out) }" aria-label="Body cams">
    <header class="bar">
      <h1>Body cams</h1>
      <button v-if="opened && who && !left && (home || !alone)" type="button" class="backb" @click="back"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" /></svg>{{ home || 'Back' }}</button>
      <nav v-if="tabs.length > 1" aria-label="Party and orgs">
        <button v-for="t in tabs" :key="t.key" type="button" :class="{ on: on ? on.includes(t.key) : t.key === tab }" :aria-pressed="on ? on.includes(t.key) : t.key === tab" @click="emit('tab', t.key)">{{ t.label }}</button>
      </nav>
      <div class="roll">
        <button v-for="t in list" :key="t.id" type="button" :class="t.state" :title="say(t)" :aria-label="say(t)" @click="pick(t.mates[0].row.id)"><i /></button>
      </div>
      <span v-if="self" class="self" :class="{ on: selfLive }" role="status">{{ self }}</span>
      <button v-if="offered" type="button" class="opt" :aria-pressed="live" title="Live cams, at most four at once" @click="emit('live', !live)"><i />Live</button>
      <button v-if="offered || cams.size" type="button" class="opt" :aria-pressed="effect" title="Helmet cam look" @click="setEffect">Effect</button>
      <button v-if="canFull" type="button" class="full" :title="full ? 'Leave full screen' : 'Full screen'" :aria-label="full ? 'Leave full screen' : 'Full screen'" @click="setFull">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="full ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'" /></svg>
      </button>
    </header>

    <div v-if="!list.length && !left" class="empty"><slot /></div>

    <div v-else-if="left" class="focus">
      <div class="left" role="status"><b>{{ missing }}</b><div><button v-if="home" type="button" @click="back">Back to {{ home }}</button><button type="button" @click="everybody">{{ home ? 'Show everybody' : 'Back to everybody' }}</button></div></div>
    </div>

    <div v-else-if="opened && who" class="focus">
      <CamsOpen :who="who" :tile="opened" :cams="props.cams" :events="detail.events" :trend="detail.trend" :spot="detail.spot" :contract="detail.contract" :state="doing.get(opened.id)" :trip="trips.get(opened.id) ?? null" :effect="effect" :back="phone ? home || (alone ? '' : 'Everybody') : ''" @close="back" @mate="pick" />
    </div>

    <div v-else class="wall">
      <div ref="wallEl" class="rows">
        <div v-for="r in rows" :key="r[0].id" class="row" :class="{ vessel: crewed(r[0]), stretch }" :style="vesselStyle(r) ?? { '--across': columns }">
          <template v-for="t in r" :key="t.id">
            <ShipPanel v-if="crewed(t)" class="cell" :class="{ calm: !out(t) }" :style="{ '--rows': t.mates.length }" :tile="t" :cams="props.cams" :notes="notes" :doing="doing.get(t.id)" :trip="trips.get(t.id) ?? null" :speeds="speeds" :now="now" :effect="effect" @open="pick" />
            <PersonPanel v-else class="cell" :class="{ calm: !out(t) }" :tile="t" :cams="props.cams" :note="notes.get(t.mates[0].row.id)" :doing="doing.get(t.id)" :trip="trips.get(t.id) ?? null" :speeds="speeds" :now="now" :effect="effect" strip @open="pick" />
          </template>
        </div>
      </div>
      <div v-if="low.length" class="low">
        <template v-for="t in low" :key="t.id">
          <CamsShip v-if="t.ship" :tile="t" :state="doing.get(t.id)" size="strip" @pick="pick" />
          <CamsPerson v-else :person="t.mates[0].person" :gear="t.mates[0].extra?.gear" size="strip" @pick="pick" />
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.wallpage { flex: 1; min-height: 0; width: 100%; box-sizing: border-box; display: flex; flex-direction: column; gap: 8px; padding: 8px; overflow: hidden; position: relative; background: var(--tl-bg); color: var(--tl-text); font-family: Inter, 'Segoe UI', system-ui, sans-serif; font-size: 13px; }
.wallpage button { border-radius: 0; }
.bar { flex: none; display: flex; align-items: stretch; height: 46px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
h1 { display: flex; align-items: center; margin: 0; padding: 0 24px 0 14px; font-size: 12px; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-on-acc); background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%); transition: background 0.4s; }
.alarm h1 { background: var(--tl-alarm); }
nav { display: flex; padding: 0 6px; min-width: 0; overflow-x: auto; scrollbar-width: none; } nav::-webkit-scrollbar { display: none; }
nav button { flex: none; min-width: 44px; padding: 0 14px; font-size: 13px; font-weight: 650; color: var(--tl-dim); } nav .on { color: var(--tl-text); box-shadow: inset 0 -2px 0 var(--tl-acc); }
.roll { flex: 1; min-width: 0; overflow: hidden; display: flex; align-items: center; justify-content: center; gap: 4px; } .roll button { flex: 0 1 30px; min-width: 8px; height: 26px; display: grid; place-items: center; }
.roll i { width: 100%; height: 9px; background: var(--tl-acc); clip-path: polygon(5px 0, 100% 0, calc(100% - 5px) 100%, 0 100%); } .roll .hurt i { height: 15px; background: var(--tl-warn); } .roll .down i, .roll .dead i { height: 22px; background: var(--tl-alarm); } .roll .lost i { background: var(--tl-faint); }
.self { flex: none; align-self: center; padding: 0 12px; font-size: 12px; font-weight: 700; color: var(--tl-dim); white-space: nowrap; } .self.on { color: var(--tl-warn); }
.opt { display: flex; align-items: center; gap: 6px; padding: 0 14px; font-size: 12px; font-weight: 700; color: var(--tl-dim); border-left: 1px solid var(--tl-line-soft); } .opt i { width: 8px; height: 8px; border-radius: 50%; border: 1.5px solid currentColor; } .opt[aria-pressed='true'] { color: var(--tl-acc-hi); box-shadow: inset 0 -2px 0 var(--tl-acc); } .opt[aria-pressed='true'] i { background: currentColor; }
.backb { flex: none; display: flex; align-items: center; gap: 4px; padding: 0 14px 0 8px; font-size: 13px; font-weight: 700; color: var(--tl-text); border-right: 1px solid var(--tl-line-soft); } .backb svg { width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 2.4; }
.full { width: 46px; display: grid; place-items: center; color: var(--tl-dim); border-left: 1px solid var(--tl-line-soft); } .full svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; }
.wallpage button:hover { color: #fff; } .bar button:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.empty { flex: 1; min-height: 0; display: grid; place-items: center; padding: 16px; overflow: auto; }

.wall, .rows { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.rows { overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
.row:not(.vessel):not(.stretch) > .cell { max-width: calc((100% - (var(--across) - 1) * 8px) / var(--across)); }
/* A panel is never lower than it can be read: with many, the wall scrolls. */
.row { flex: 1 0 256px; min-height: 0; display: flex; gap: 8px; } .row > .cell { flex: 1 1 0; min-width: 0; transition: opacity 0.5s; }
.row.vessel { flex-basis: 300px; }
.hush .calm { opacity: 0.55; }
.low { flex: none; max-height: 45%; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); grid-auto-rows: 104px; gap: 8px; }
.focus { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; container: focus / inline-size; }
/* above phone size the box has its own height, so the opened view can follow its shape */
@media (min-width: 768px) { .focus { container-type: size; } }

.left { flex: 1; display: grid; place-content: center; justify-items: center; gap: 16px; background: var(--tl-panel); border: 1px solid var(--tl-line); font-size: 18px; } .left div { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; } .left button { min-height: 44px; padding: 0 18px; font: 700 14px Inter, 'Segoe UI', system-ui, sans-serif; color: #0b0b0e; background: var(--tl-acc); border: 0; cursor: pointer; } .left button:hover { color: #0b0b0e; background: var(--tl-acc-hi); }
@media (max-width: 767px) {
  .wallpage { padding: 0 0 24px; gap: 6px; overflow: hidden auto; } .bar { position: sticky; top: 0; z-index: 5; border-width: 0 0 1px; } h1, .full, .backb { display: none; } .roll { flex: 1 1 60px; justify-content: flex-end; padding: 0 8px; gap: 2px; } .roll button { pointer-events: none; flex-basis: 16px; min-width: 4px; } .opt { min-width: 44px; padding: 0 10px; }
  /* the tabs have their own lines: nothing of them is cut off */
  .bar { flex-wrap: wrap; height: auto; min-height: 46px; } .opt, .self, .roll { min-height: 40px; } nav { order: -1; flex: 1 0 100%; flex-wrap: wrap; overflow: visible; border-bottom: 1px solid var(--tl-line-soft); } nav button { flex: 1 0 auto; min-height: 40px; padding: 0 10px; }
  .wall, .rows, .row, .focus { flex: none; gap: 6px; } .rows { overflow: visible; } .row { flex-direction: column; } .wall, .focus { padding: 0 6px; } .row > .cell { flex: none; max-width: none !important; height: 440px; } .row.vessel { flex: none !important; } .row.vessel > .cell { height: calc(470px + var(--rows, 2) * 84px); }
  .low { max-height: none; }
}
@media (prefers-reduced-motion: reduce) { .row > .cell, h1 { transition: none; } }
</style>
