<script setup lang="ts">
/** The Org and Party tabs: everybody as cards or a table. It asks only while it is shown. */
import { onBeforeUnmount, ref } from 'vue';
import OverviewRoom from '../overview/OverviewRoom.vue';

defineProps<{ kind: 'org' | 'party' }>();
const api = window.voidlogTelemetry?.wall;
/** Another account: a new page, nothing of the last one stays. */
const account = ref(0);
const stop = api?.onEvent((event) => event === 'reset' && account.value++);
onBeforeUnmount(() => stop?.());
</script>

<template>
  <div class="bc">
    <OverviewRoom v-if="api" :key="account" :api="api" :kind="kind" />
  </div>
</template>

<style scoped>
.bc { height: 100%; min-height: 0; display: flex; }
</style>
