<script setup lang="ts">
/**
 * The Cams tab: the website's body cam wall (src/telemetry/cams), for your party or your orgs. Its requests and
 * its socket go through the main process. It asks only while it is shown: leaving the tab closes it.
 */
import { useAccount } from './use-account';
import CamsRoom from './CamsRoom.vue';

const api = window.voidlogTelemetry?.wall;
/** Another account: a new page, nothing of the last one stays. */
const { who, account } = useAccount(api);
</script>

<template>
  <div class="bc" data-test="bodycams">
    <CamsRoom v-if="api && who !== undefined" :key="account" :account="who" :api="api" />
  </div>
</template>

<style scoped>
.bc { height: 100%; min-height: 0; display: flex; }
</style>
