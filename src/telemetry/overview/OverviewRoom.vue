<script setup lang="ts">
/**
 * The Org or Party tab of one account: everybody as cards or as a table, filtered and searched. A click opens the
 * person in the Telemetry page's own views; Back returns here, to the same place in the list.
 */
import { PLACES } from '../cams/place';
import { computed, onBeforeUnmount, onMounted, ref, watch, provide } from 'vue';
import { roomFor } from '../layout/grid';
import OverviewCard from './OverviewCard.vue';
import OverviewTable from './OverviewTable.vue';
import { cardColumns, cardRows, counts, gunsOf, readLines, readingsOf, itemOf, ordered, shown, sorted, type Filter, type SortKey } from './rules';
import { useAppWallHost, type WallApi } from '../cams/app-host';
import { provideWallClock } from '../cams/rules/clock';
import type { Source } from '../cams/rules/feed';
import { keepPlaces } from '../cams/rules/room';
import { useCamsWall } from '../cams/useCamsWall';
import { useTelemetry } from '../useTelemetry';
import { agoText } from '../../../shared/telemetry/live-model';

const props = defineProps<{ api: WallApi; kind: 'org' | 'party' }>();

/** The org choice of 0.3.3x: '' = all of them. */
const ORG_KEY = 'telemetry.orgShown';
const LAYOUT_KEY = 'telemetry.overview.layout';
const PICTURE_KEY = 'telemetry.overview.picture';

const orgs = ref<string[]>([]);
const tag = ref(localStorage.getItem(ORG_KEY) ?? '');
const answered = ref(props.kind === 'party');
const signedOut = ref(false);
const offline = ref(false);
/** The org shown; a choice that is no longer one of yours means all. */
const current = computed(() => (orgs.value.includes(tag.value) ? tag.value : ''));
const source = computed<Source | Source[] | null>(() => {
  if (!answered.value) return null;
  if (props.kind === 'party') return { kind: 'party' };
  const of = (t: string): Source => ({ kind: 'org', tag: t });
  if (current.value) return of(current.value);
  return orgs.value.length ? orgs.value.map(of) : null;
});
const host = useAppWallHost(props.api);
const clock = provideWallClock();
const { status, tiles, cams, place: places, trips, doing, notes, show, orgOf, live, liveOnly } = useCamsWall(source, clock, host);
provide(PLACES, places);
/** Still pictures; live only on the card pointed at. */
liveOnly([]);
live.value = true;
const point = (id: string | null) => liveOnly(id ? [id] : []);

const places = ref<string[]>([]);
watch(tiles, (now) => (places.value = keepPlaces(places.value, now.map((t) => ({ id: t.id, name: t.mates[0].row.name, first: !!t.ship })))), { immediate: true });
const items = computed(() => tiles.value.map((t) => itemOf(t, doing.get(t.id))));
const count = computed(() => counts(items.value));
const filter = ref<Filter>('all');
const search = ref('');
const FILTERS: Array<[Filter, string]> = [['all', 'All'], ['ships', 'In ships'], ['foot', 'On foot'], ['help', 'Needs help']];
const sort = ref<SortKey | null>(null);
const down = ref(false);
function sortBy(key: SortKey) {
  if (sort.value !== key) [sort.value, down.value] = [key, false];
  else if (!down.value) down.value = true;
  else sort.value = null;
}
const list = computed(() => {
  const some = ordered(shown(items.value, filter.value, search.value), places.value);
  return layout.value === 'table' && sort.value ? sorted(some, sort.value, down.value) : some;
});

const chosenLayout = ref(localStorage.getItem(LAYOUT_KEY));
/** Cards first; with very many people the table is the first choice. */
const layout = computed(() => (chosenLayout.value === 'table' || chosenLayout.value === 'cards' ? chosenLayout.value : count.value.all >= 25 ? 'table' : 'cards'));
const width = ref(0);
const columns = computed(() => cardColumns(list.value.length, width.value));
const height = ref(0);
/** A row of cards shares its lines, so it is worked out here and not in the card. */
const rows = computed(() =>
  cardRows(
    list.value.map(({ tile }) => {
      const m = tile.mates[0];
      const faces = tile.ship?.faces.length;
      return { ship: !!tile.ship, aboard: tile.mates.length, guns: tile.ship ? 0 : gunsOf(m.extra?.gear).length, camera: cams.has(m.row.id) || places.has(m.row.id), lastShip: !tile.ship && !!m.extra?.lastShip, contract: tile.mates.some((x) => x.extra?.contract), reads: !tile.ship ? readLines(readingsOf(m)) : faces === 4 ? 3 : faces === 2 ? 2 : 1 };
    }),
    columns.value,
    height.value,
    width.value,
  ),
);
const rowOf = (n: number) => rows.value[Math.floor(n / columns.value)];
/** The rest of the bar, where it is narrow. */
const menu = ref(false);

/** What happened to anybody listed, the newest first. */
const happenedHere = computed(() =>
  list.value
    .flatMap((i) => i.tile.mates.flatMap((m) => (notes.get(m.row.id)?.events ?? []).map((e) => ({ ...e, id: m.row.id, key: `${m.row.id}:${e.key}`, who: m.row.name }))))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
);
const panel = ref(false);
const alerts = ref(false);
const inPanel = computed(() => (alerts.value ? happenedHere.value.filter((e) => e.severity !== 'info') : happenedHere.value).slice(0, 60));

const setLayout = (l: 'cards' | 'table') => localStorage.setItem(LAYOUT_KEY, (chosenLayout.value = l));
const PICTURES = ['auto', 'camera', 'ship'] as const;
const PICTURE_WORD = { auto: 'Auto', camera: 'Camera', ship: 'Ship' };
const LAYOUT_WORD = { cards: 'Cards', table: 'Table' };
const picture = ref<(typeof PICTURES)[number]>(PICTURES.find((p) => p === localStorage.getItem(PICTURE_KEY)) ?? 'auto');
const setPicture = (p: (typeof PICTURES)[number]) => localStorage.setItem(PICTURE_KEY, (picture.value = p));
const pickOrg = (t: string) => localStorage.setItem(ORG_KEY, (tag.value = t));

/** Still pictures only, and only of those listed. */
watch(() => list.value.flatMap((i) => i.tile.mates.slice(0, 4).map((m) => m.row.id)).join('\n'), (ids) => show(ids ? ids.split('\n') : [], null), { immediate: true });

const { openPerson } = useTelemetry();
function open(id: string) {
  const item = items.value.find((i) => i.tile.mates.some((m) => m.row.id === id));
  const m = item?.tile.mates.find((x) => x.row.id === id);
  if (m) openPerson({ userId: id, username: m.row.name, org: props.kind === 'org' ? current.value || orgOf(id) : '', ship: item!.tile.ship?.name ?? '', receivedAt: '' });
}
const sitePage = (page: string) => window.voidlogTelemetry?.sitePage?.(page);

const now = ref(Date.now());
let leave: (() => void) | undefined;
let again: ReturnType<typeof setTimeout> | undefined;
let gone = false;
let sized: ResizeObserver | undefined;
async function askOrgs() {
  const r = await props.api.get('/overlay/my-orgs');
  if (gone) return;
  signedOut.value = r?.status === 401;
  offline.value = !r || r.status >= 500;
  if (offline.value) return void (again = setTimeout(askOrgs, 10_000));
  const listed: unknown[] = Array.isArray(r!.body?.orgs) ? r!.body.orgs : [];
  orgs.value = [...new Set(listed.map((o: any) => String(o?.tag ?? '').toUpperCase()).filter(Boolean))];
  answered.value = true;
}
/** Where the list was, to come back to it after somebody was opened. */
const scroller = ref<HTMLElement | null>(null);
const SCROLL_KEY = `telemetry.overview.scroll.${props.kind}`;
let restored = false;
watch(list, () => {
  if (restored || !list.value.length) return;
  restored = true;
  requestAnimationFrame(() => scroller.value && (scroller.value.scrollTop = Number(sessionStorage.getItem(SCROLL_KEY)) || 0));
}, { immediate: true, flush: 'post' });
const onScroll = () => restored && sessionStorage.setItem(SCROLL_KEY, String(scroller.value?.scrollTop ?? 0));
onMounted(() => {
  leave = clock.look((t) => t - now.value > 4900 && (now.value = t));
  void askOrgs(); // also how the Party page learns that you are signed out
  if (scroller.value && typeof ResizeObserver === 'function') (sized = new ResizeObserver(([e]) => ([width.value, height.value] = [e.contentRect.width, roomFor(e.contentRect.height)]))).observe(scroller.value);
  [width.value, height.value] = [scroller.value?.clientWidth ?? 0, scroller.value?.clientHeight ?? 0];
});
onBeforeUnmount(() => {
  gone = true;
  sized?.disconnect();
  clearTimeout(again);
  leave?.();
});

const empty = computed(() => {
  if (signedOut.value) return 'Sign in to see your party and your org mates here.';
  if (offline.value) return 'No connection to VOIDLOG.GG. This page fills again once it is back.';
  if (props.kind === 'org' && answered.value && !orgs.value.length) return 'You are in no org here. Verify your org on voidlog.gg and it opens here.';
  if (status.value === 'connecting') return 'Connecting';
  if (items.value.length) return 'Nobody matches.';
  if (props.kind === 'party') return status.value === 'none' ? 'You are not in a party. Join one in the game and it opens here.' : 'Party members appear while they play with the app running.';
  return status.value === 'denied' ? 'Only verified members can open this org.' : 'Nobody here right now. Members appear while they play and share live telemetry with this org.';
});
</script>

<template>
  <section class="ov" :data-test="`overview-${kind}`">
    <header class="bar">
      <h2>{{ kind === 'org' ? 'Org' : 'Party' }}</h2>
      <nav v-if="kind === 'org' && orgs.length > 1" aria-label="Org">
        <button type="button" :class="{ on: !current }" :aria-pressed="!current" data-test="org-all" @click="pickOrg('')">All orgs</button>
        <button v-for="o in orgs" :key="o" type="button" :class="{ on: o === current }" :aria-pressed="o === current" @click="pickOrg(o)">{{ o }}</button>
      </nav>
      <button type="button" class="view" :class="{ on: menu }" :aria-expanded="menu" data-test="ov-view" @click="menu = !menu">View</button>
      <div class="tools" :class="{ open: menu }">
        <div class="filters" role="group" aria-label="Show">
          <button v-for="[k, label] in FILTERS" :key="k" type="button" :class="{ on: filter === k, help: k === 'help' && count.help }" :aria-pressed="filter === k" :data-test="`ov-filter-${k}`" @click="filter = k">{{ label }} <i>{{ count[k] }}</i></button>
        </div>
        <div role="group" aria-label="Layout">
          <button v-for="l in ['cards', 'table'] as const" :key="l" type="button" :class="{ on: layout === l }" :aria-pressed="layout === l" :data-test="`ov-${l}`" @click="setLayout(l)">{{ LAYOUT_WORD[l] }}</button>
        </div>
        <div class="menu">
          <div role="group" aria-label="Picture">
            <button v-for="p in PICTURES" :key="p" type="button" :class="{ on: picture === p }" :aria-pressed="picture === p" :data-test="`ov-picture-${p}`" @click="setPicture(p)">{{ PICTURE_WORD[p] }}</button>
          </div>
          <input v-if="count.all >= 8 || search" v-model="search" type="search" placeholder="Search" aria-label="Search by name" />
          <button type="button" :class="{ on: panel }" :aria-pressed="panel" data-test="ov-events" @click="panel = !panel">Events</button>
          <button v-if="kind === 'party'" type="button" data-test="ov-manage" @click="sitePage('/party')">Manage party</button>
          <template v-else-if="current || orgs.length === 1">
            <button type="button" data-test="ov-members" @click="sitePage(`/orgs/${current || orgs[0]}?tab=members`)">All members</button>
            <button type="button" data-test="ov-overlay" @click="sitePage(`/orgs/${current || orgs[0]}?tab=overlay`)">Overlay layout</button>
          </template>
        </div>
      </div>
    </header>
    <div class="mid" :class="{ paneled: panel }">
      <div ref="scroller" class="scroll" @scroll="onScroll">
        <p v-if="!list.length" class="tl-empty msg" role="status" data-test="ov-empty">{{ empty }}</p>
        <OverviewTable v-else-if="layout === 'table'" :items="list" :cams="cams" :notes="notes" :doing="doing" :trips="trips" :picture="picture" :now="now" :sort="sort" :down="down" @open="open" @sort="sortBy" />
        <div v-else class="cards" :style="{ '--cols': columns, gridTemplateRows: rows.map((r) => `${r.height}px`).join(' ') }">
          <OverviewCard v-for="(i, n) in list" :key="i.id" :item="i" :lines="rowOf(n).lines" :reads="rowOf(n).reads" :tall="rowOf(n).tall" :cams="cams" :notes="notes" :doing="doing.get(i.id)" :trip="trips.get(i.id) ?? null" :picture="picture" :now="now" :wide="width ? width / columns - 8 : 0" @open="open" @point="point" />
        </div>
      </div>
      <aside v-if="panel" class="log" data-test="ov-log">
        <header>
          <button type="button" :class="{ on: !alerts }" :aria-pressed="!alerts" @click="alerts = false">All</button>
          <button type="button" :class="{ on: alerts }" :aria-pressed="alerts" data-test="ov-alerts" @click="alerts = true">Alerts</button>
        </header>
        <ul>
          <li v-for="e in inPanel" :key="e.key" :class="e.severity"><button type="button" @click="open(e.id)"><b>{{ e.who }}</b><span>{{ e.text }}</span><time>{{ agoText(now, e.at) }}</time></button></li>
        </ul>
        <p v-if="!inPanel.length" class="tl-empty">Nothing yet.</p>
      </aside>
    </div>
    <footer class="ticker" data-test="ov-ticker">
      <h3>{{ kind === 'org' ? 'Org' : 'Party' }}</h3>
      <button v-for="e in happenedHere.slice(0, 8)" :key="e.key" type="button" :class="e.severity" @click="open(e.id)"><b>{{ e.who }}</b> {{ e.text }} <time>{{ agoText(now, e.at) }}</time></button>
      <p v-if="!happenedHere.length">Nothing yet.</p>
    </footer>
  </section>
</template>

<style scoped>
.ov { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; container: ov / inline-size; color: var(--tl-text); font-size: 13px; }
.bar { position: relative; flex: none; display: flex; flex-wrap: wrap; align-items: stretch; min-height: 40px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
h2 { flex: none; display: flex; align-items: center; margin: 0; padding: 0 24px 0 14px; font-size: 11px; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; color: var(--tl-on-acc); background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
nav, .tools, .tools > div, .menu > div { display: flex; } .view { display: none; } .tools { margin-left: auto; flex-wrap: wrap; justify-content: flex-end; min-width: 0; } .tools > * { border-left: 1px solid var(--tl-line-soft); }
.bar button { flex: none; min-height: 38px; padding: 0 12px; border: 0; border-radius: 0; background: none; font: inherit; font-size: 12px; font-weight: 700; color: var(--tl-dim); cursor: pointer; white-space: nowrap; }
.bar nav { padding: 0 6px; }
@media (pointer: coarse) { .bar button { min-height: 44px; } }
.bar button:hover { color: #fff; } .bar button.on { color: #fff; box-shadow: inset 0 -2px 0 var(--tl-acc); } .bar button.help { color: var(--tl-warn); } .bar button:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.bar button i { margin-left: 4px; font-style: normal; color: var(--tl-faint); }
input { width: 130px; padding: 0 10px; border: 0; border-left: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; font-size: 12px; }
.mid { flex: 1; min-height: 0; display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); gap: 8px; } .mid.paneled { grid-template-columns: minmax(0, 1fr) 320px; }
.scroll { min-width: 0; min-height: 0; overflow: hidden auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
.msg { margin: 40px auto; max-width: 44ch; text-align: center; }
.cards { display: grid; grid-template-columns: repeat(var(--cols), minmax(0, 1fr)); gap: 8px; align-content: start; }
.log { min-height: 0; display: flex; flex-direction: column; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.log header { flex: none; display: flex; border-bottom: 1px solid var(--tl-line); } .log button { border: 0; background: none; font: inherit; color: inherit; cursor: pointer; }
.log header button { min-height: 36px; padding: 0 14px; font-size: 12px; font-weight: 700; color: var(--tl-dim); } .log header button.on { color: #fff; box-shadow: inset 0 -2px 0 var(--tl-acc); }
.log ul { flex: 1; min-height: 0; margin: 0; padding: 0; list-style: none; overflow-y: auto; scrollbar-width: thin; scrollbar-color: var(--tl-faint) transparent; }
.log li button { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 0 8px; padding: 6px 12px; border-bottom: 1px solid var(--tl-line-soft); text-align: left; } .log li b { color: #fff; font-size: 12px; } .log li span { grid-column: 1; font-size: 12.5px; } .log time, .ticker time { color: var(--tl-faint); } .log li time { grid-area: 1 / 2; }
.warn span, .ticker button.warn b { color: var(--tl-warn); } .alert span, .ticker button.alert b { color: var(--tl-bad); }
.ticker { flex: none; display: flex; overflow: hidden; height: 30px; flex-wrap: wrap; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.ticker p { margin: 0; align-self: center; padding: 0 14px; font-size: 12px; color: var(--tl-faint); }
.ticker h3 { height: 28px; display: flex; align-items: center; margin: 0; padding: 0 14px; border-right: 1px solid var(--tl-line-soft); font-size: 10px; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; color: var(--tl-acc-hi); }
.ticker button { height: 28px; padding: 0 14px; border: 0; border-right: 1px solid var(--tl-line-soft); background: none; font: inherit; font-size: 12px; color: var(--tl-text); white-space: nowrap; cursor: pointer; } .ticker b { margin-right: 4px; font-size: 10px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-acc-hi); }
@container ov (max-width: 899px) { .mid.paneled { grid-template-columns: minmax(0, 1fr); } .mid.paneled .scroll { display: none; } }
/* one row: what is used less sits behind VIEW */
@container ov (max-width: 1499px) {
  .view { display: block; order: 3; border-left: 1px solid var(--tl-line-soft); }
  .tools > .menu { display: none; position: absolute; z-index: 5; right: -1px; top: 100%; min-width: 220px; flex-direction: column; align-items: stretch; background: var(--tl-panel); border: 1px solid var(--tl-line); }
  .menu > * { border-bottom: 1px solid var(--tl-line-soft); } .menu > button { text-align: left; } .tools.open > .menu { display: flex; } .menu input { width: auto; min-height: 36px; border: 0; border-bottom: 1px solid var(--tl-line-soft); }
}
/* narrow: the tabs, and VIEW with everything else */
@container ov (max-width: 639px) {
  .view { margin-left: auto; }
  .tools { display: none; } .tools.open { display: flex; position: absolute; z-index: 5; left: -1px; right: -1px; top: 100%; flex-direction: column; background: var(--tl-panel); border: 1px solid var(--tl-line); }
  .tools > * { border-left: 0; border-bottom: 1px solid var(--tl-line-soft); flex-wrap: wrap; }
  .tools > .menu { position: static; display: flex; border: 0; } .bar button { padding: 0 9px; }
}
</style>
