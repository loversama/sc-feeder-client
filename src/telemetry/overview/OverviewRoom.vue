<script setup lang="ts">
/**
 * The Org or Party tab of one account: everybody as cards or as a table, filtered and searched. A click opens the
 * person in the Telemetry page's own views; Back returns here, to the same place in the list.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import OverviewCard from './OverviewCard.vue';
import OverviewTable from './OverviewTable.vue';
import { counts, itemOf, ordered, shown, sorted, type Filter, type SortKey } from './rules';
import { useAppWallHost, type WallApi } from '../cams/app-host';
import { provideWallClock } from '../cams/rules/clock';
import type { Source } from '../cams/rules/feed';
import { keepPlaces } from '../cams/rules/room';
import { useCamsWall } from '../cams/useCamsWall';
import { useTelemetry } from '../useTelemetry';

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
const { status, tiles, cams, trips, doing, notes, show, orgOf } = useCamsWall(source, clock, host);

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
const setLayout = (l: 'cards' | 'table') => localStorage.setItem(LAYOUT_KEY, (chosenLayout.value = l));
const PICTURES = ['auto', 'camera', 'ship'] as const;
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
  if (props.kind === 'org') void askOrgs();
});
onBeforeUnmount(() => {
  gone = true;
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
      <div class="tools">
        <div role="group" aria-label="Show">
          <button v-for="[k, label] in FILTERS" :key="k" type="button" :class="{ on: filter === k, help: k === 'help' && count.help }" :aria-pressed="filter === k" :data-test="`ov-filter-${k}`" @click="filter = k">{{ label }} <i>{{ count[k] }}</i></button>
        </div>
        <input v-if="count.all >= 8 || search" v-model="search" type="search" placeholder="Search" aria-label="Search by name" />
        <div role="group" aria-label="Picture">
          <button v-for="p in PICTURES" :key="p" type="button" :class="{ on: picture === p }" :aria-pressed="picture === p" :data-test="`ov-picture-${p}`" @click="setPicture(p)">{{ p }}</button>
        </div>
        <div role="group" aria-label="Layout">
          <button v-for="l in ['cards', 'table'] as const" :key="l" type="button" :class="{ on: layout === l }" :aria-pressed="layout === l" :data-test="`ov-${l}`" @click="setLayout(l)">{{ l }}</button>
        </div>
        <button v-if="kind === 'party'" type="button" data-test="ov-manage" @click="sitePage('/party')">Manage party</button>
        <button v-else-if="current || orgs.length === 1" type="button" data-test="ov-overlay" @click="sitePage(`/orgs/${current || orgs[0]}?tab=overlay`)">Overlay layout</button>
      </div>
    </header>
    <div ref="scroller" class="scroll" @scroll="onScroll">
      <p v-if="!list.length" class="tl-empty msg" role="status" data-test="ov-empty">{{ empty }}</p>
      <OverviewTable v-else-if="layout === 'table'" :items="list" :cams="cams" :notes="notes" :doing="doing" :trips="trips" :picture="picture" :now="now" :sort="sort" :down="down" @open="open" @sort="sortBy" />
      <div v-else class="cards" :class="`n${Math.min(list.length, 5)}`">
        <OverviewCard v-for="i in list" :key="i.id" :item="i" :cams="cams" :notes="notes" :doing="doing.get(i.id)" :trip="trips.get(i.id) ?? null" :picture="picture" :now="now" @open="open" />
      </div>
    </div>
  </section>
</template>

<style scoped>
.ov { flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; gap: 8px; container: ov / inline-size; color: var(--tl-text); font-size: 13px; }
.bar { flex: none; display: flex; flex-wrap: wrap; align-items: stretch; min-height: 40px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
h2 { display: flex; align-items: center; margin: 0; padding: 0 24px 0 14px; font-size: 11px; font-weight: 800; letter-spacing: 0.18em; text-transform: uppercase; color: var(--tl-on-acc); background: var(--tl-acc); clip-path: polygon(0 0, 100% 0, calc(100% - 12px) 100%, 0 100%); }
nav, .tools, .tools > div { display: flex; } .tools { margin-left: auto; flex-wrap: wrap; justify-content: flex-end; } .tools > * { border-left: 1px solid var(--tl-line-soft); }
.bar button { min-height: 38px; padding: 0 12px; border: 0; border-radius: 0; background: none; font: inherit; font-size: 12px; font-weight: 700; text-transform: capitalize; color: var(--tl-dim); cursor: pointer; white-space: nowrap; }
.bar nav { padding: 0 6px; } .bar nav button { text-transform: none; }
@media (pointer: coarse) { .bar button { min-height: 44px; } }
.bar button:hover { color: #fff; } .bar button.on { color: #fff; box-shadow: inset 0 -2px 0 var(--tl-acc); } .bar button.help { color: var(--tl-warn); } .bar button:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.bar button i { margin-left: 4px; font-style: normal; color: var(--tl-faint); }
input { width: 130px; padding: 0 10px; border: 0; border-left: 1px solid var(--tl-line-soft); background: none; color: var(--tl-text); font: inherit; font-size: 12px; }
.scroll { flex: 1; min-height: 0; overflow: hidden auto; scrollbar-width: thin; }
.msg { margin: 40px auto; max-width: 44ch; text-align: center; }
.cards { display: grid; grid-template-columns: minmax(0, 1fr); grid-auto-rows: minmax(340px, 1fr); gap: 8px; min-height: 100%; }
@container ov (min-width: 640px) { .cards:not(.n1) { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@container ov (min-width: 1200px) { .cards.n5 { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
@container ov (min-width: 1700px) { .cards.n5 { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
