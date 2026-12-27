<script setup lang="ts">
/** The panel of the search dropdown (look of the results: plans/search-look-1223.md). Draws what useSearch holds. */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { eventTimeText, missingText, nameParts, totalText, variantsText, viewOf, type SearchKind, type SearchResult, KIND_ONE, whenText } from '../../shared/search/searchCore';
import { columnCount, hasMore, pageCount, TILE_KINDS } from '../../shared/search/searchLayout';
import SearchThumb from './SearchThumb.vue';
import type { Search } from './useSearch';

const props = defineProps<{ search: Search }>();
/** How tall the panel would be with all of it shown: the view it lies in is sized by this. */
const emit = defineEmits<{ height: [px: number] }>();
const state = computed(() => props.search.state.value);
const view = computed(() => viewOf(state.value));
/** The filter that is asked for lights up at once; the rows keep the layout of the answer they came from. */
const asked = computed(() => props.search.kind.value);
const kind = computed(() => props.search.view.value.kind);
const rows = computed(() => (view.value === 'results' || view.value === 'similar' ? props.search.order.value : []));
const picked = computed(() => rows.value[state.value.selected]?.id ?? '');
const pick = (r: SearchResult) => props.search.select(rows.value.findIndex((x) => x.id === r.id));
/** A dimmed row belongs to an older text: it cannot be opened. */
const open = (r: SearchResult) => !loading.value && props.search.go(r.page);
/** A click on a filter or a row leaves the keyboard in the search field. */
const keepFocus = (e: MouseEvent) => (e.target as Element).closest('button') && e.preventDefault();
/** The first search has nothing to dim: grey rows, but only if it takes a moment. */
const loading = computed(() => state.value.phase === 'loading');
const stale = computed(() => loading.value && view.value !== 'searching');
const kinds = computed(() => props.search.kinds.value);
const all = computed(() => ({ total: kinds.value.reduce((n, k) => n + k.total, 0), more: kinds.value.some((k) => k.more) }));
const missing = computed(() => (state.value.phase === 'ready' ? missingText(state.value.answer?.missing ?? []) : ''));
const tiles = computed(() => !!kind.value && TILE_KINDS.includes(kind.value));
const pages = computed(() => pageCount(state.value.answer?.kinds.find((k) => k.kind === kind.value), props.search.view.value.page, rows.value.length, props.search.pageSize));
const pageList = computed(() => {
  const at = props.search.view.value.page, last = pages.value;
  const from = Math.max(1, Math.min(at - 2, last - 4));
  return Array.from({ length: Math.min(5, last) }, (_, i) => from + i);
});
/** The answer's own word for a kind. */
const side = (r: SearchResult) => (r.at ? whenText(r.at) : variantsText(r));
const when = (r: SearchResult) => (r.at ? eventTimeText(r.at) : undefined);

const root = ref<HTMLElement | null>(null);
const inner = ref<HTMLElement | null>(null);
let ro: ResizeObserver | undefined;
let tall: ResizeObserver | undefined;
onMounted(() => {
  ro = new ResizeObserver(([e]) => (props.search.columns.value = columnCount(e.contentRect.width)));
  if (root.value) ro.observe(root.value);
  // The content, the room around it (5 px) and the frame (1 px).
  tall = new ResizeObserver(() => inner.value && emit('height', inner.value.offsetHeight + 12));
  if (inner.value) tall.observe(inner.value);
});
onBeforeUnmount(() => {
  ro?.disconnect();
  tall?.disconnect();
});
const inView = (selector: string) => void nextTick(() => root.value?.querySelector(selector)?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
watch(() => state.value.selected, () => inView('.sel'));
watch(asked, () => inView('.chips .on'));
</script>

<template>
  <div class="sr" :aria-busy="loading" @mousedown="keepFocus">
    <!-- A ship's picture is its plain top view; this draws it as the website's purple line drawing (ShipHologram.vue). -->
    <svg class="defs" aria-hidden="true">
      <filter id="search-holo" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
        <feConvolveMatrix in="SourceGraphic" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" preserveAlpha="true" result="lap" />
        <feColorMatrix in="lap" type="matrix" values="0 0 0 0 0.74  0 0 0 0 0.72  0 0 0 0 1  1.6 1.6 1.6 0 -0.12" result="lines" />
        <feComposite in="lines" in2="SourceAlpha" operator="in" result="linesIn" />
        <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0.45  0 0 0 0 0.43  0 0 0 0 0.98  0.22 0.22 0.22 0 0.02" result="bodyRaw" />
        <feComposite in="bodyRaw" in2="SourceAlpha" operator="in" result="body" />
        <feMorphology in="SourceAlpha" operator="dilate" radius="0.6" result="grown" />
        <feComposite in="grown" in2="SourceAlpha" operator="out" result="edge" />
        <feFlood flood-color="#c9c9ff" result="edgeFill" />
        <feComposite in="edgeFill" in2="edge" operator="in" result="edgeLine" />
        <feMerge><feMergeNode in="body" /><feMergeNode in="linesIn" /><feMergeNode in="edgeLine" /></feMerge>
      </filter>
    </svg>
    <div v-if="loading" class="line" />
    <div ref="root" class="body" aria-live="polite">
      <div ref="inner" class="inner">
      <div v-if="kinds.length" class="chips" role="tablist" aria-label="Result type">
        <button type="button" role="tab" :aria-selected="!asked" :class="{ on: !asked }" @click="search.show(null)">All<span>{{ totalText(all) }}</span></button>
        <button v-for="k in kinds" :key="k.kind" type="button" role="tab" :aria-selected="asked === k.kind" :class="{ on: asked === k.kind }" @click="search.show(k.kind)">{{ k.label }}<span>{{ totalText(k) }}</span></button>
      </div>

      <div v-if="view === 'offline'" class="note mid"><b>You are offline</b><p>Search works again when you are connected.</p></div>
      <div v-else-if="view === 'error'" class="note mid"><b>The search did not answer</b><button type="button" class="go" @click="search.retry()">Try again</button></div>
      <div v-else-if="view === 'nothing'" class="note mid"><b>Nothing found for “{{ state.q }}”</b><p>Try a shorter word or another spelling.</p></div>
      <div v-else-if="view === 'searching'" class="skeleton" aria-label="Searching"><div v-for="n in 4" :key="n"><i /><span><i /><i /></span></div></div>
      <template v-else>
        <div v-if="view === 'similar'" class="note">Nothing for <b>{{ state.q }}</b>. Similar names:</div>
        <div v-if="missing" class="note">{{ missing }}. <button type="button" class="link" @click="search.retry()">Try again</button></div>

        <template v-if="!kind">
          <div class="cols" :class="{ stale }">
            <div v-for="(col, c) in search.cols.value" :key="c">
              <template v-for="block in col" :key="block.best ? 'best' : block.group.kind">
                <button v-if="block.best" type="button" class="best" :class="[block.best.picture?.fit, { sel: block.best.id === picked }]" :data-path="block.best.page" :title="block.best.name" @mousemove="pick(block.best)" @click="open(block.best)">
                  <span class="art"><SearchThumb :result="block.best" :size="64" /></span>
                  <q>{{ KIND_ONE[block.best.kind] }}</q>
                  <span class="cap">
                    <small>{{ [block.best.fact, side(block.best)].filter(Boolean).join(' · ') }}</small>
                    <b><template v-for="(part, i) in nameParts(block.best.name, block.best.mark)" :key="i"><mark v-if="part.on">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></b>
                  </span>
                  <kbd>Enter</kbd>
                </button>
                <section v-else class="panel">
                  <header>
                    <s /><h3>{{ block.group.label }}</h3><i />
                    <button v-if="hasMore(block.group, search.cols.value)" type="button" @click="search.show(block.group.kind)">Show all {{ totalText(block.group) }}</button>
                    <em v-else>{{ totalText(block.group) }}</em>
                  </header>
                  <button v-for="r in block.group.results" :key="r.id" type="button" class="r" :class="{ sel: r.id === picked }" :data-path="r.page" :title="r.name" @mousemove="pick(r)" @click="open(r)">
                    <SearchThumb :result="r" />
                    <span class="t"><b><template v-for="(part, i) in nameParts(r.name, r.mark)" :key="i"><mark v-if="part.on">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></b><small>{{ r.fact }}</small></span>
                    <em v-if="side(r)" :title="when(r)">{{ side(r) }}</em>
                  </button>
                </section>
              </template>
            </div>
          </div>
        </template>

        <template v-else>
          <div :class="[tiles ? 'tiles' : 'list', { stale }]">
            <button v-for="r in rows" :key="r.id" type="button" :class="[tiles ? 'tile' : 'r', r.picture?.fit, { sel: r.id === picked }]" :data-path="r.page" :title="r.name" @mousemove="pick(r)" @click="open(r)">
              <span v-if="tiles" class="art"><SearchThumb :result="r" :size="44" /></span>
              <SearchThumb v-else :result="r" />
              <span class="t">
                <small v-if="tiles">{{ r.fact }}</small>
                <b><template v-for="(part, i) in nameParts(r.name, r.mark)" :key="i"><mark v-if="part.on">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></b>
                <small v-if="!tiles">{{ r.fact }}</small>
              </span>
              <em v-if="!tiles && side(r)" :title="when(r)">{{ side(r) }}</em>
            </button>
          </div>
          <nav v-if="pages > 1" class="pg" aria-label="Pages">
            <button type="button" :disabled="search.view.value.page <= 1" aria-label="Previous page" @click="search.show(kind, search.view.value.page - 1)">‹</button>
            <button v-for="n in pageList" :key="n" type="button" :class="{ on: n === search.view.value.page }" @click="search.show(kind, n)">{{ n }}</button>
            <button type="button" :disabled="search.view.value.page >= pages" aria-label="Next page" @click="search.show(kind, search.view.value.page + 1)">›</button>
          </nav>
        </template>
      </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
.sr { --a: var(--th-acc, #8484fc); --hi: var(--th-acc-hi, #a5a5ff); --l: var(--th-line, rgba(255, 255, 255, 0.11)); --ls: var(--th-line-soft, rgba(255, 255, 255, 0.06)); max-height: calc(100vh - 12px); display: flex; flex-direction: column; font-size: 13px; line-height: 1.35;
  border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 45%, transparent); box-shadow: 0 4px 8px rgba(0, 0, 0, 0.6);
  background: radial-gradient(60vw 60vh at 85% 8%, color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 16%, transparent), transparent 70%), linear-gradient(rgba(255, 255, 255, 0.022) 1px, transparent 1px) 0 0 / 48px 48px, linear-gradient(90deg, rgba(255, 255, 255, 0.022) 1px, transparent 1px) 0 0 / 48px 48px, var(--th-bg, #0b0b0e); }
.defs { position: absolute; width: 0; height: 0; }
.line { flex: none; height: 2px; margin-bottom: -2px; z-index: 1; background: linear-gradient(90deg, transparent 10%, var(--a) 30%, transparent 55%), color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 15%, transparent); }
.body { flex: 0 1 auto; min-height: 0; overflow-y: auto; padding: 5px; }
.inner { display: flex; flex-direction: column; gap: 8px; }
.inner > * { flex: none; }
button { background: none; border: 0; padding: 0; cursor: pointer; color: inherit; font: inherit; text-align: left; }
button:focus-visible { outline: 2px solid var(--hi); outline-offset: -2px; }
mark { background: none; color: var(--hi); }
.stale { opacity: 0.45; pointer-events: none; }

.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chips button { display: flex; align-items: center; gap: 8px; height: 32px; padding: 0 11px; border: 1px solid var(--l); background: var(--th-panel, #131317); color: var(--th-text, #d6d6de); font-weight: 600; font-size: 12.5px; white-space: nowrap; }
.chips span { color: var(--hi); font-weight: 700; }
.chips .on { background: var(--a); border-color: var(--a); color: var(--th-on-acc, #0b0b0e); clip-path: polygon(0 0, 100% 0, 100% calc(100% - 8px), calc(100% - 8px) 100%, 0 100%); }
.chips .on span { color: var(--th-on-acc, #0b0b0e); }

.note { padding: 8px 13px; border: 1px solid var(--l); border-left: 2px solid var(--a); background: var(--th-panel, #131317); color: var(--th-dim, #c9c9d3); }
.note b { color: var(--th-strong, #fff); }
/* A message on its own is the whole dropdown: the dropdown's frame is its frame. */
.note.mid { padding: 26px 22px; text-align: center; border: 0; background: none; }
.note.mid b { display: block; font-size: 15px; }
.note.mid p { margin: 3px 0 0; }
.go { margin-top: 12px; padding: 8px 16px; background: var(--a); color: var(--th-on-acc, #0b0b0e); font-weight: 800; font-size: 11.5px; letter-spacing: 0.12em; text-transform: uppercase; }
.link { color: var(--hi); font-weight: 700; }

.cols { display: flex; gap: 8px; align-items: flex-start; }
.cols > div { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 8px; }
.panel { display: flex; flex-direction: column; background: var(--th-panel, #131317); border: 1px solid var(--l); border-top-color: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 45%, transparent);
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
header { display: flex; align-items: center; gap: 9px; height: 28px; padding: 0 13px 0 14px; background: linear-gradient(90deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 20%, transparent), color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 5%, transparent)); border-bottom: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 32%, transparent); }
header s { width: 5px; height: 5px; background: var(--a); transform: rotate(45deg); }
header h3 { margin: 0; font-size: 11.5px; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: var(--th-strong, #fff); white-space: nowrap; }
header i { flex: 1; height: 9px; background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 55%, transparent) 0 1.5px, transparent 1.5px 6px); opacity: 0.65; -webkit-mask-image: linear-gradient(90deg, #000, transparent 85%); }
header em, header button { font-style: normal; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--th-acc-hi, #c1c1fd); white-space: nowrap; }
header button { padding: 3px 8px; color: var(--th-strong, #fff); background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 28%, transparent); }

.r { display: flex; align-items: center; gap: 11px; width: 100%; min-height: 44px; padding: 4px 14px 4px 8px; border-bottom: 1px solid var(--ls); color: var(--th-strong, #fff); }
.r:last-child { border-bottom: 0; }
.r.sel { background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 16%, transparent); box-shadow: inset 2px 0 var(--a); }
.t { flex: 1; min-width: 0; }
.t b { display: block; font-weight: 600; line-height: 17px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.t small { display: block; min-height: 15px; font-size: 11.5px; line-height: 15px; color: var(--th-faint, #858594); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.r em { flex: none; font-style: normal; font-weight: 600; font-size: 11.5px; color: var(--th-dim, #a9a9b6); white-space: nowrap; }

/* The picture of a large card or a tile fills its box, whatever the thumbnail would do in a row. */
.art { position: absolute; inset: 10px 14px 62px; display: grid; }
.art :deep(.th) { width: 100%; height: 100%; min-height: 0; margin: 0; background: none; border: 0; }
.art :deep(img) { position: absolute; inset: 0; }
.art :deep(.th) { position: relative; }
.art :deep(b) { font-size: 34px; }
.cover .art { inset: 0; }
.best, .tile { position: relative; overflow: hidden; border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 30%, transparent); color: var(--th-strong, #fff);
  background: linear-gradient(color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 5.5%, transparent) 1px, transparent 1px) 0 0 / 24px 24px, linear-gradient(90deg, color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 5.5%, transparent) 1px, transparent 1px) 0 0 / 24px 24px, radial-gradient(ellipse at 50% 42%, color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 26%, transparent), transparent 68%), var(--th-panel, #0d0d12);
  clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); }
.best { flex: none; height: 252px; width: 100%; }
/* The edge is cut off at two corners with the box: the slanted line is drawn there. */
.panel, .best, .tile { position: relative; }
.panel::before, .panel::after, .best::before, .best::after, .tile::before, .tile::after { content: ''; position: absolute; z-index: 3; width: 15px; height: 1px; background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 50%, transparent); transform: rotate(-45deg); pointer-events: none; }
.panel::before, .best::before, .tile::before { left: -3px; top: 3.5px; }
.panel::after, .best::after, .tile::after { right: -3px; bottom: 3.5px; }
.best.sel::before, .best.sel::after, .tile.sel::before, .tile.sel::after { height: 2px; background: var(--a); }
.best.sel, .tile.sel { border-color: var(--a); box-shadow: inset 0 0 0 1px var(--a); }
.best q { position: absolute; z-index: 1; top: 0; right: 0; quotes: none; padding: 7px 12px 6px 20px; background: var(--a); color: var(--th-on-acc, #0b0b0e); font-weight: 800; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; clip-path: polygon(10px 0, 100% 0, 100% 100%, 0 100%); }
.cap { position: absolute; left: 0; right: 0; bottom: 0; padding: 8px 70px 10px 14px; background: rgba(19, 19, 23, 0.88); border-top: 1px solid var(--l); }
.cap small { display: block; font-size: 12.5px; color: var(--th-dim, #a9a9b6); line-height: 17px; }
.cap b { display: block; font-size: 20px; line-height: 25px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cap mark { color: var(--hi); }
kbd { position: absolute; right: 14px; bottom: 16px; font: 700 10px/1.35 Inter, 'Segoe UI', system-ui, sans-serif; letter-spacing: 0.08em; text-transform: uppercase; padding: 3px 7px; border: 1px solid color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 55%, transparent); color: #c7c7ff; background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 10%, transparent); border-radius: 2px; }

.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(196px, 1fr)); gap: 8px; }
.tile { height: 186px; min-width: 0; }
.tile .art { inset: 10px 14px 72px; }
.tile.cover .art { inset: 0; }
.tile .t { position: absolute; left: 0; right: 0; bottom: 0; padding: 8px 14px 10px; background: rgba(19, 19, 23, 0.88); border-top: 1px solid var(--l); }
.tile .t b { min-height: 34px; white-space: normal; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
.list { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 0 8px; }
.list .r { min-width: 0; background: var(--th-panel, #131317); border: 1px solid var(--ls); }
.list .r.sel { background: var(--th-raise, #22222f); }

.pg { display: flex; justify-content: center; gap: 6px; }
.pg button { min-width: 34px; height: 32px; padding: 0 10px; text-align: center; border: 1px solid var(--l); background: var(--th-panel, #131317); color: var(--th-text, #d6d6de); font-weight: 700; }
.pg .on { background: var(--a); color: var(--th-on-acc, #0b0b0e); }
.pg button:disabled { opacity: 0.4; cursor: default; }

.skeleton { display: flex; flex-direction: column; max-width: 560px; animation: appear 0s linear 0.15s both; }
.skeleton > div { display: flex; align-items: center; gap: 11px; height: 45px; }
.skeleton > div > i { width: 52px; height: 34px; background: rgba(255, 255, 255, 0.07); }
.skeleton span { flex: 1; }
.skeleton span i { display: block; height: 10px; width: 46%; margin: 5px 0; background: rgba(255, 255, 255, 0.07); }
.skeleton span i + i { width: 28%; }
@keyframes appear { from { visibility: hidden; } to { visibility: visible; } }

@media (max-width: 700px) {
  .chips { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; min-height: 38px; -webkit-mask-image: linear-gradient(90deg, #000 90%, transparent); }
  .chips button { height: 38px; flex: none; }
  .best { height: 215px; }
  .r { min-height: 48px; }
  .tiles { grid-template-columns: 1fr 1fr; }
  .tile { height: 172px; }
  .list { grid-template-columns: minmax(0, 1fr); }
  kbd { display: none; }
}
</style>
