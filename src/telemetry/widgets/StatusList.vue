<script setup lang="ts">
/** Cells that fill the box in as many columns as fit. Shared by Power and Assists. */
defineProps<{ items: { label: string; state: string; text: string; title?: string }[]; empty: string }>();
</script>

<template>
  <div v-if="items.length" class="list" :style="{ '--n': items.length }">
    <div v-for="i in items" :key="i.label" class="tl-st th-lamp" :class="i.state" :title="i.title"><i /><span>{{ i.label }}</span><em>{{ i.text }}</em></div>
  </div>
  <div v-else class="none"><p class="tl-empty">{{ empty }}</p></div>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.list { height: 100%; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(var(--min, 150px), 1fr)); grid-auto-rows: minmax(21px, 1fr); gap: 1px; padding: 1px; }
@container w (min-height: 230px) { .tl-st { font-size: 14px; padding-inline: 14px; } .tl-st > span { font-size: clamp(12.5px, 2.4cqw, 15px); } }
</style>
