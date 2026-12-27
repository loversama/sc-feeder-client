<script setup lang="ts">
/**
 * Text with its names as links: to their page on voidlog.gg where there is one. A place without a page opens the
 * map, as it always has.
 */
import { computed } from 'vue';
import WikiName from './WikiName.vue';
import { wikiPage } from '../../composables/useWikiLinks';
import type { PlaceRef } from '../../../shared/feed-view';
import type { NameRef, WikiAsk } from '../../../shared/wiki-names';

const props = defineProps<{ text: string; places?: PlaceRef[]; names?: NameRef[] }>();

type Part = { text: string; ask?: WikiAsk; map?: string };
const parts = computed(() => {
  const refs: Array<Part> = [
    ...(props.places ?? []).map((p) => ({ text: p.text, ask: { kind: 'place' as const, id: p.id }, map: p.id })),
    ...(props.names ?? []).map((n) => ({ text: n.text, ask: { kind: n.kind, id: n.id, proven: n.proven }, ...(n.kind === 'place' ? { map: n.id } : {}) })),
  ];
  let rest: Part[] = [{ text: props.text }];
  for (const r of refs) {
    rest = rest.flatMap((part) => {
      const at = part.ask ? -1 : part.text.indexOf(r.text);
      if (at < 0) return [part];
      return [{ text: part.text.slice(0, at) }, r, { text: part.text.slice(at + r.text.length) }].filter((x) => x.text);
    });
  }
  return rest;
});
const openMap = (id: string) => { void window.logMonitorApi?.openMapAt?.(id); };
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"><WikiName v-if="p.ask && wikiPage(p.ask)" :page="wikiPage(p.ask)">{{ p.text }}</WikiName><span v-else-if="p.map" class="place" role="link" tabindex="0" :title="`Show ${p.text} on the map`" @click.stop.prevent="openMap(p.map)" @keydown.enter.stop.prevent="openMap(p.map)">{{ p.text }}</span><template v-else>{{ p.text }}</template></template>
</template>

<style scoped>
.place { color: inherit; cursor: pointer; border-radius: 2px; }
.place:hover { text-decoration: underline; }
.place:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: 1px; }
</style>
