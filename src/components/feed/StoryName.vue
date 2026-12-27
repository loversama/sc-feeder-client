<script setup lang="ts">
/** A person in a story: org and NPC tag, and the name as a link to their page where there is one. */
import { computed } from 'vue';
import WikiName from './WikiName.vue';
import TelemetryName from '../TelemetryName.vue';
import { wikiPage } from '../../composables/useWikiLinks';
import type { Person } from './story';

const props = defineProps<{ person: Person; possessive?: boolean }>();
const orgPage = computed(() => (props.person.org ? wikiPage({ kind: 'org', id: props.person.org }) : undefined));
const page = computed(() =>
  props.person.id ? wikiPage({ kind: props.person.npc ? 'npc' : 'player', id: props.person.id, ...(props.person.proven ? { proven: true } : {}) }) : undefined,
);
</script>

<template><i v-if="person.org" class="tag"><WikiName :page="orgPage">{{ person.org }}</WikiName></i><WikiName v-if="person.npc" :page="page">{{ person.name }}</WikiName><TelemetryName v-else :id="person.id ?? person.name" :page="page">{{ person.name }}</TelemetryName><i v-if="person.npc" class="tag after">NPC</i><template v-if="possessive">’s</template></template>

<style scoped>
.tag { font-style: normal; font-size: 9.5px; font-weight: 700; letter-spacing: .08em; color: var(--th-dim, #a9a9b6); border: 1px solid var(--th-line, rgba(255, 255, 255, .2)); padding: 1px 4px; margin-right: 5px; vertical-align: 1.5px; white-space: nowrap; }
.tag.after { margin: 0 0 0 5px; }
</style>
