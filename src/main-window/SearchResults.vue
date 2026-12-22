<script setup lang="ts">
/** Search results over the content area: tabs, sections, keyboard selection. Draws what it is given. */
import { computed, reactive } from 'vue';
import { allResultsPath, GROUPS, type Found, type Group } from './useSearch';

const props = defineProps<{ found: Found; group: Group | 'all'; selected: string; status: 'searching' | 'done' | 'failed'; query: string }>();
const emit = defineEmits<{ (e: 'group', g: Group | 'all'): void; (e: 'open', path: string): void; (e: 'retry'): void }>();

const total = computed(() => GROUPS.reduce((n, g) => n + props.found[g.key].length, 0));
const shown = computed(() => GROUPS.filter((g) => (props.group === 'all' || props.group === g.key) && props.found[g.key].length));
const broken = reactive(new Set<string>());
const initials = (s: string) => s.replace(/[^\p{L}\p{N} ]/gu, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';
</script>

<template>
  <div class="sr">
    <div class="tabs" role="tablist" aria-label="Result type">
      <button type="button" role="tab" :aria-selected="group === 'all'" :class="{ on: group === 'all' }" @click="emit('group', 'all')">All<i v-if="total">{{ total }}</i></button>
      <button v-for="g in GROUPS" :key="g.key" type="button" role="tab" :aria-selected="group === g.key" :class="{ on: group === g.key }" @click="emit('group', g.key)">{{ g.label }}<i v-if="found[g.key].length">{{ found[g.key].length }}</i></button>
    </div>
    <div class="body">
      <button type="button" class="r allr" :class="{ sel: allResultsPath(query) === selected }" :data-path="allResultsPath(query)" @click="emit('open', allResultsPath(query))">
        <span class="tx"><b>All results for “{{ query.trim() }}”</b><em>Ships, places, gear and contracts too</em></span>
      </button>
      <div v-if="status === 'failed'" class="msg"><b>Search is not answering</b><p>It runs on VOIDLOG.GG, which could not be reached just now.</p><button type="button" class="go" @click="emit('retry')">Try again</button></div>
      <div v-else-if="status === 'searching' && !total" class="msg"><p>Searching…</p></div>
      <div v-else-if="!total" class="msg"><b>Nothing found for “{{ query }}”</b><p>Try part of a player, organization or event name.</p></div>
      <section v-for="g in shown" :key="g.key">
        <h2>{{ g.label }}</h2>
        <button v-for="r in group === 'all' ? found[g.key].slice(0, 5) : found[g.key]" :key="r.path" type="button" class="r" :class="{ sel: r.path === selected }" :data-path="r.path" @click="emit('open', r.path)">
          <span v-if="g.key !== 'events'" class="pic"><img v-if="r.image && !broken.has(r.image)" :src="r.image" alt="" @error="broken.add(r.image)" /><template v-else>{{ initials(r.title) }}</template></span>
          <span class="tx"><b>{{ r.title }}</b><em v-if="r.note">{{ r.note }}</em></span>
        </button>
        <button v-if="group === 'all' && found[g.key].length > 5" type="button" class="more" @click="emit('group', g.key)">Show all {{ found[g.key].length }}</button>
      </section>
    </div>
  </div>
</template>

<style scoped>
.sr { position: absolute; inset: 0; display: flex; flex-direction: column; background: #171719; }
.tabs { flex: none; display: flex; gap: 2px; padding: 0 clamp(12px, 4vw, 48px); border-bottom: 1px solid #2c2c30; overflow-x: auto; }
button { background: none; border: 0; cursor: pointer; color: inherit; font: inherit; }
.tabs button { padding: 12px 14px 10px; font-size: 13.5px; font-weight: 600; color: #a1a1ae; border-bottom: 2px solid transparent; white-space: nowrap; }
.tabs button:hover { color: #fff; }
.tabs button.on { color: #fff; border-color: #8484fc; }
.tabs i { margin-left: 7px; font-style: normal; font-size: 12px; color: #8a8a96; }
.body { flex: 1; min-height: 0; overflow-y: auto; padding: 8px clamp(12px, 4vw, 48px) 32px; }
section { max-width: 880px; }
h2 { margin: 18px 0 6px; font-size: 13px; font-weight: 600; color: #8a8a96; }
.r { display: flex; align-items: center; gap: 12px; width: 100%; padding: 8px 10px; text-align: left; }
.r:hover, .r.sel { background: #26262b; }
.r.sel { box-shadow: inset 2px 0 0 #8484fc; }
.pic { flex: none; width: 34px; height: 34px; display: grid; place-items: center; overflow: hidden; background: #34345c; color: #d6d6ff; font-size: 12px; font-weight: 700; }
.pic img { width: 100%; height: 100%; object-fit: cover; }
.allr { max-width: 880px; margin-top: 4px; }
.tx { min-width: 0; display: flex; flex-direction: column; }
.tx b { font-size: 14px; font-weight: 600; color: #fff; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.tx em { font-style: normal; font-size: 12.5px; color: #a1a1ae; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.more { padding: 8px 10px; font-size: 13px; color: #a5a5ff; }
.more:hover { text-decoration: underline; }
.msg { padding: 14vh 12px 0; text-align: center; color: #a1a1ae; }
.msg b { display: block; font-size: 19px; color: #fff; }
.msg p { margin: 6px 0 0; }
.go { margin-top: 16px; padding: 8px 18px; background: #8484fc; color: #0b0b0e; font-weight: 700; }
button:focus-visible { outline: 2px solid #a5a5ff; outline-offset: -2px; }
</style>
