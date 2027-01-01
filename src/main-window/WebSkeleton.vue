<script setup lang="ts">
/** The shape of the page that is on its way. Only seen on a first load. */
import type { WebSection } from '../../shared/main-view';
defineProps<{ section: WebSection }>();
</script>

<template>
  <!-- The map: nothing but its own dark sky, edge to edge. The line under the header says it is on its way. -->
  <div v-if="section === 'map'" class="sky" aria-hidden="true" />
  <div v-else class="sk" aria-hidden="true">
    <template v-if="section === 'leaderboard' || section === 'events'">
      <div class="row"><div class="b t" /><div class="b p" /></div>
      <div class="list grow"><div v-for="i in 14" :key="i" class="b" :style="{ opacity: 1 - i * 0.06 }" /></div>
    </template>
    <template v-else>
      <div v-if="section === 'profile'" class="row"><div class="b a" /><div class="col"><div class="b t" /><div class="b p" /></div></div>
      <div v-else class="row"><div class="b t" /></div>
      <div class="tiles"><div v-for="i in 4" :key="i" class="b" /></div>
      <div class="two grow"><div class="b" /><div class="b" /></div>
    </template>
  </div>
</template>

<style scoped>
.sky { position: absolute; inset: 0; background: #0b0b0e; }
.sk { position: absolute; inset: 0; display: flex; flex-direction: column; gap: 16px; padding: 28px clamp(16px, 5vw, 96px); overflow: hidden; }
.b { background: var(--th-raise, #212124); animation: sk 1.6s ease-in-out infinite; }
.row { display: flex; gap: 16px; align-items: center; }
.col { display: grid; gap: 10px; }
.a { width: 84px; height: 84px; }
.t { width: 260px; max-width: 60vw; height: 28px; }
.p { width: 180px; max-width: 40vw; height: 14px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px; }
.tiles .b { height: 92px; }
.two { display: grid; grid-template-columns: 2fr 1fr; gap: 16px; }
.list { display: grid; grid-auto-rows: 46px; gap: 8px; align-content: start; }
.grow { flex: 1; min-height: 0; }
@keyframes sk { 50% { opacity: 0.55; } }
@media (prefers-reduced-motion: reduce) { .b { animation: none; } }
</style>
