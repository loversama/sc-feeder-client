<script setup lang="ts">
/** Search results over the content area, one group per kind. Draws the state it is given. */
import { computed, reactive, watch, ref, nextTick } from 'vue';
import { Activity, Bot, ClipboardList, Crosshair, Gem, MapPin, Package, Rocket, ScrollText, Shield, Swords, User, Users } from 'lucide-vue-next';
import { eventTimeText, groupResults, missingText, nameParts, orderedResults, totalText, variantsText, viewOf, type SearchKind, type SearchState } from '../../shared/search/searchCore';
import { allResultsPath } from './useSearch';

const props = defineProps<{ state: SearchState; query: string }>();
const emit = defineEmits<{ (e: 'open', path: string): void; (e: 'retry'): void }>();

/** The same icons as KIND_ICON names for the website. */
const ICON = {
  ship: Rocket, location: MapPin, weapon: Swords, 'ship-weapon': Crosshair, material: Gem, armour: Shield, npc: Bot,
  item: Package, blueprint: ScrollText, mission: ClipboardList, player: User, org: Users, event: Activity,
} satisfies Record<SearchKind, unknown>;

const view = computed(() => viewOf(props.state));
/** Rows of an earlier answer stay while the next one is on its way, dimmed. */
const stale = computed(() => props.state.phase === 'loading');
const groups = computed(() => (view.value === 'results' || view.value === 'similar' ? groupResults(props.state.answer) : []));
const rows = computed(() => orderedResults(props.state.answer));
const selected = computed(() => rows.value[props.state.selected]?.id ?? '');
const allSelected = computed(() => props.state.selected >= 0 && props.state.selected === rows.value.length);
const missing = computed(() => (props.state.phase === 'ready' ? missingText(props.state.answer?.missing ?? []) : ''));
const broken = reactive(new Set<string>());
const usable = (url?: string) => !!url && url.startsWith('https://') && !broken.has(url);

const body = ref<HTMLElement | null>(null);
watch(() => props.state.selected, () => void nextTick(() => body.value?.querySelector('.sel')?.scrollIntoView({ block: 'nearest' })));
</script>

<template>
  <div class="sr">
    <div ref="body" class="body" aria-live="polite">
      <div v-if="view === 'offline'" class="msg"><b>You are offline</b><p>Search needs a connection. The feed's own search still works.</p></div>
      <div v-else-if="view === 'error'" class="msg"><b>Search is not answering</b><p>VOIDLOG.GG could not be reached just now.</p><button type="button" class="go" @click="emit('retry')">Try again</button></div>
      <div v-else-if="view === 'searching'" class="msg"><p>Searching…</p></div>
      <div v-else-if="view === 'nothing'" class="msg"><b>Nothing found for “{{ state.q }}”</b></div>
      <template v-else>
        <p v-if="view === 'similar'" class="note">Nothing for “{{ state.q }}”. Similar names:</p>
        <section v-for="g in groups" :key="g.kind" :class="{ stale }">
          <h2>{{ g.label }}<i>{{ totalText(g) }}</i><button v-if="g.more || g.total > g.results.length" type="button" class="more" @click="emit('open', allResultsPath(query, g.kind))">Show all</button></h2>
          <button v-for="r in g.results" :key="r.id" type="button" class="r" :class="{ sel: r.id === selected }" :data-path="r.page" @click="emit('open', r.page)">
            <span class="pic" :class="r.picture?.fit">
              <img v-if="usable(r.picture?.url)" :src="r.picture!.url" alt="" @error="broken.add(r.picture!.url)" />
              <component :is="ICON[r.kind]" v-else :size="18" aria-hidden="true" />
            </span>
            <span class="tx">
              <b><template v-for="(part, i) in nameParts(r.name, r.mark)" :key="i"><mark v-if="part.on">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></b>
              <em v-if="r.fact">{{ r.fact }}</em>
            </span>
            <span v-if="variantsText(r) || r.at" class="side">{{ r.at ? eventTimeText(r.at) : variantsText(r) }}</span>
          </button>
        </section>
      </template>
      <p v-if="missing" class="note">{{ missing }}</p>
      <button v-if="view !== 'offline'" type="button" class="r allr" :class="{ sel: allSelected }" :data-path="allResultsPath(query)" @click="emit('open', allResultsPath(query))"><span class="tx"><b>All results for “{{ query.trim() }}”</b></span></button>
    </div>
  </div>
</template>

<style scoped>
.sr { position: absolute; inset: 0; display: flex; flex-direction: column; background: #171719; }
.body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px clamp(12px, 4vw, 48px) 32px; }
button { background: none; border: 0; cursor: pointer; color: inherit; font: inherit; }
section, .r, .note { max-width: 880px; }
section.stale { opacity: 0.45; }
h2 { display: flex; align-items: baseline; gap: 8px; margin: 16px 0 4px; font-size: 13px; font-weight: 600; color: #8a8a96; }
h2 i { font-style: normal; font-size: 12px; }
.more { margin-left: auto; font-size: 13px; color: #a5a5ff; }
.more:hover { text-decoration: underline; }
.r { display: flex; align-items: center; gap: 12px; width: 100%; height: 44px; padding: 0 10px; text-align: left; }
.r:hover, .r.sel { background: #26262b; }
.r.sel { box-shadow: inset 2px 0 0 #8484fc; }
.pic { flex: none; width: 36px; height: 36px; display: grid; place-items: center; overflow: hidden; color: #a5a5ff; }
.pic img { width: 100%; height: 100%; object-fit: contain; }
.pic.cover img, .pic.face img { object-fit: cover; }
.pic.face { border-radius: 50%; }
.tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.tx b { font-size: 14px; font-weight: 600; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tx mark { background: none; color: #a5a5ff; }
.tx em { font-style: normal; font-size: 12.5px; color: #a1a1ae; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.side { flex: none; font-size: 12px; color: #8a8a96; white-space: nowrap; }
.allr { margin-top: 12px; }
.note { margin: 12px 0 0; padding: 0 10px; font-size: 13px; color: #a1a1ae; }
.msg { padding: 14vh 12px 0; text-align: center; color: #a1a1ae; }
.msg b { display: block; font-size: 19px; color: #fff; }
.msg p { margin: 6px 0 0; }
.go { margin-top: 16px; padding: 8px 18px; background: #8484fc; color: #0b0b0e; font-weight: 700; }
button:focus-visible { outline: 2px solid #a5a5ff; outline-offset: -2px; }
</style>
