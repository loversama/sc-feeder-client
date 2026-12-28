<script setup lang="ts">
/**
 * A player name in the feed. When the server already lets you see that player's live telemetry (same
 * verified org, sharing, in game) the name becomes a button that opens it; otherwise it is plain text.
 */
import { computed } from 'vue';
import { useLivePeople } from '../composables/useLivePeople';
import WikiName from './feed/WikiName.vue';

/** `page`: their page on the website, when they are not live. */
const props = defineProps<{ id: string; page?: string }>();
const { find } = useLivePeople();
const person = computed(() => find(props.id));
const open = () => person.value && window.voidlogTelemetry?.open({ ...person.value });
</script>

<template>
  <button v-if="person" type="button" class="tn" :title="`${person.username} is live${person.ship ? ` in a ${person.ship}` : ''}: open their telemetry`" @click.stop="open" @mousedown.stop><slot /><i aria-hidden="true" /></button>
  <WikiName v-else :page="page"><slot /></WikiName>
</template>

<style scoped>
.tn { display: inline; padding: 0; font: inherit; color: inherit; background: none; border: 0; border-bottom: 1px dashed currentColor; cursor: pointer; }
.tn:hover { color: var(--th-strong, #fff); }
.tn:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
i { display: inline-block; width: 6px; height: 6px; margin-left: 5px; border-radius: 50%; background: #4ade80; vertical-align: middle; }
</style>
