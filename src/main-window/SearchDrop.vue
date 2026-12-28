<script setup lang="ts">
/** Holds the search and draws it. The text and the keys come from the field in the window's bar. */
import { onBeforeUnmount, onMounted, watch } from 'vue';
import SearchResults from './SearchResults.vue';
import { useSearch } from './useSearch';

const api = window.voidlogSearchDrop;
const search = useSearch((path) => api?.pick(path));
/** Nothing to show has no height. */
watch(search.open, (on) => on || api?.size(0));

const offs: Array<(() => void) | undefined> = [];
const online = () => search.state.value.phase === 'offline' && search.retry();
/** A click in here has taken the keyboard from the field. */
const back = () => api?.refocus();
onMounted(() => {
  offs.push(
    api?.onText((text) => {
      search.query.value = text;
      if (text) search.input();
      else search.clear();
    }),
    api?.onKey((key) => search.key({ key, preventDefault: () => {} } as KeyboardEvent)),
  );
  window.addEventListener('online', online);
  window.addEventListener('mouseup', back);
  api?.ready();
});
onBeforeUnmount(() => {
  offs.forEach((f) => f?.());
  window.removeEventListener('online', online);
  window.removeEventListener('mouseup', back);
});
</script>

<template>
  <div class="drop">
    <SearchResults v-if="search.open.value" :search="search" @height="(h) => api?.size(h + 12)" />
  </div>
</template>

<style scoped>
.drop { padding: 4px 8px 8px; font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: var(--th-text, #ececf1); }
</style>

<style>
html, body, #app { background: transparent !important; overflow: hidden; margin: 0; }
</style>
