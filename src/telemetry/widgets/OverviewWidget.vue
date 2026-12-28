<script setup lang="ts">
/** The Org and Party tabs: everybody as cards or a table. It asks only while it is shown. */
import { useAccount } from './use-account';
import OverviewRoom from '../overview/OverviewRoom.vue';

defineProps<{ kind: 'org' | 'party' }>();
const api = window.voidlogTelemetry?.wall;
/** Another account: a new page, nothing of the last one stays. */
const { who, account } = useAccount(api);
</script>

<template>
  <div class="bc">
    <OverviewRoom v-if="api && who !== undefined" :key="account" :account="who" :api="api" :kind="kind" />
  </div>
</template>

<style scoped>
.bc { height: 100%; min-height: 0; display: flex; }
</style>
