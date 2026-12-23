<script setup lang="ts">
/** The Org mark, the same one as in Telemetry's left bar. Goes inside el-icon like the other menu icons. */
import { IC } from '../../shared/telemetry/live-model';
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path :d="IC.org" /></svg>
</template>
