<script setup lang="ts">
/** Label / value pairs, evenly spread over the box; several columns when it is wide. */
defineProps<{ items: { label: string; value: string; level?: string }[]; empty: string }>();
</script>

<template>
  <dl v-if="items.length" class="kv">
    <div v-for="i in items" :key="i.label"><dt>{{ i.label }}</dt><dd :class="i.level" :title="i.value">{{ i.value }}</dd></div>
  </dl>
  <div v-else class="none"><p class="tl-empty">{{ empty }}</p></div>
</template>

<style scoped>
.none { height: 100%; display: grid; }
.kv { margin: 0; height: 100%; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); grid-auto-rows: minmax(26px, 76px); align-content: space-evenly; gap: 0 24px; }
.kv > div { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; border-bottom: 1px solid var(--tl-line-soft); }
dt { color: var(--tl-dim); font-size: 12.5px; white-space: nowrap; }
dd { margin: 0; font-weight: 600; color: var(--tl-strong); text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: clamp(13px, 6cqh, 17px); }
/* a tall box reads better as one list */
@container w (max-aspect-ratio: 8/5) and (min-height: 150px) { .kv { grid-template-columns: minmax(0, 1fr); } dt { font-size: clamp(12.5px, 3.2cqh, 16px); } dd { font-size: clamp(13px, 5cqh, 26px); } }
dd.warn { color: var(--tl-warn); }
dd.bad { color: var(--tl-bad); }
</style>
