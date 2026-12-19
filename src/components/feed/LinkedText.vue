<script setup lang="ts">
/** Text with its place names as links to the map. The one place in the client where such a link is made. */
import { computed } from 'vue';
import type { PlaceRef } from '../../../shared/feed-view';

const props = defineProps<{ text: string; places?: PlaceRef[] }>();

const parts = computed(() => {
  let rest: Array<{ text: string; id?: string }> = [{ text: props.text }];
  for (const p of props.places ?? []) {
    rest = rest.flatMap((part) => {
      const at = part.id ? -1 : part.text.indexOf(p.text);
      if (at < 0) return [part];
      return [{ text: part.text.slice(0, at) }, { text: p.text, id: p.id }, { text: part.text.slice(at + p.text.length) }].filter((x) => x.text);
    });
  }
  return rest;
});
const open = (id: string) => { void window.logMonitorApi?.openMapAt?.(id); };
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><span v-if="p.id" class="place" role="link" tabindex="0" :title="`Show ${p.text} on the map`" @click.stop.prevent="open(p.id)" @keydown.enter.stop.prevent="open(p.id)">{{ p.text }}</span><template v-else>{{ p.text }}</template></template>
</template>

<style scoped>
.place { color: inherit; cursor: pointer; border-radius: 2px; }
.place:hover { text-decoration: underline; }
.place:focus-visible { outline: 1px solid #a5a5ff; outline-offset: 1px; }
</style>
