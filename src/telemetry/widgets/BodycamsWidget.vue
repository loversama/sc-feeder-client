<script setup lang="ts">
/**
 * The Cams tab: the website's body cam wall (src/telemetry/cams), for your party or one of your orgs. Its requests and
 * its socket go through the main process. It asks only while it is shown: leaving the tab closes it.
 */
import { onBeforeUnmount, ref } from 'vue';
import CamsRoom from './CamsRoom.vue';

const api = window.voidlogTelemetry?.wall;
/** Another account: a new wall, nothing of the last one stays. */
const account = ref(0);
const stop = api?.onEvent((event) => event === 'reset' && account.value++);
onBeforeUnmount(() => stop?.());
</script>

<template>
  <div class="bc" data-test="bodycams">
    <CamsRoom v-if="api" :key="account" :api="api" />
  </div>
</template>

<style scoped>
.bc { height: 100%; min-height: 0; display: flex; }
</style>
