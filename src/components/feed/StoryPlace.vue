<script setup lang="ts">
/** A place, weapon or ship: its page where there is one; a place without a page opens the map, as it always has. */
import { computed } from 'vue';
import WikiName from './WikiName.vue';
import { wikiPage } from '../../composables/useWikiLinks';
import type { WikiKind } from '../../../shared/wiki-names';
import type { Named } from './story';

const props = defineProps<{ named: Named; kind: WikiKind }>();
const page = computed(() => (props.named.id ? wikiPage({ kind: props.kind, id: props.named.id }) : undefined));
const onMap = computed(() => !page.value && props.kind === 'place' && !!props.named.id);
const openMap = () => { void window.logMonitorApi?.openMapAt?.(props.named.id!); };
</script>

<template><span v-if="onMap" class="map-name" role="link" tabindex="0" :title="`Show ${named.name} on the map`" @click.stop.prevent="openMap" @keydown.enter.stop.prevent="openMap">{{ named.name }}</span><WikiName v-else :page="page">{{ named.name }}</WikiName></template>

<style scoped>
.map-name { cursor: pointer; border-radius: 2px; }
.map-name:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: 1px; }
</style>
