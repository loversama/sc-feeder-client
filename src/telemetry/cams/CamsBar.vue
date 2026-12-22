<script setup lang="ts">
/** A reading with its bar: ten white segments, coloured only when it is low. `pct` null: not known. */
withDefaults(defineProps<{ label: string; pct: number | null; level?: string; word?: string; color?: string }>(), { level: '', word: '', color: '' });
</script>

<template>
  <div class="bar" :class="level">
    <p><small>{{ label }}</small><b :style="color ? { color } : undefined">{{ word || (pct === null ? '—' : `${pct}%`) }}</b></p>
    <i><s :style="{ width: `${pct ?? 0}%`, background: color || undefined }" /></i>
  </div>
</template>

<style scoped>
.bar { min-width: 0; } p { margin: 0 0 3px; display: flex; justify-content: space-between; align-items: baseline; gap: 6px; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; overflow: hidden; }
b { font-size: 12.5px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
i { display: block; height: 7px; background: rgba(255, 255, 255, 0.09); -webkit-mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); mask: repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%); }
s { display: block; height: 100%; background: var(--tl-data, #ececf1); }
.warn b { color: var(--tl-warn); } .warn s { background: var(--tl-warn); } .bad b { color: var(--tl-bad); } .bad s { background: var(--tl-bad); }
</style>
