<script setup lang="ts">
/**
 * A reading with its bar: ten white segments, coloured only when it is low. `pct` null: not known. Where the whole
 * word doesn't fit, `icon` stands for it, with the word on hover: a word is never cut.
 */
withDefaults(defineProps<{ label: string; pct: number | null; level?: string; word?: string; color?: string; icon?: string }>(), { level: '', word: '', color: '', icon: '' });
</script>

<template>
  <div class="bar" :class="[level, { iconed: icon }]" :title="label">
    <p><svg v-if="icon" viewBox="0 0 24 24" role="img" :aria-label="label"><path :d="icon" /></svg><small>{{ label }}</small><b :style="color ? { color } : undefined">{{ word || (pct === null ? '—' : `${pct}%`) }}</b></p>
    <i class="th-bar"><s :style="{ width: `${pct ?? 0}%`, background: color || undefined }" /></i>
  </div>
</template>

<style scoped>
.bar { min-width: 0; container-type: inline-size; } p { margin: 0 0 3px; display: flex; justify-content: space-between; align-items: center; gap: 4px; line-height: 1.2; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
b { font-size: 12.5px; font-weight: 700; color: #fff; font-variant-numeric: tabular-nums; }
svg { display: none; flex: none; width: 13px; height: 13px; fill: none; stroke: var(--tl-faint); stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
i { display: block; height: 7px; background: var(--tl-track); -webkit-mask: var(--th-bar-mask, repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%)); mask: var(--th-bar-mask, repeating-linear-gradient(90deg, #000 0 calc(10% - 2px), transparent calc(10% - 2px) 10%)); }
s { display: block; height: 100%; background: var(--tl-data, #ececf1); }
.warn b { color: var(--tl-warn); } .warn s { background: var(--tl-warn); } .bad b { color: var(--tl-bad); } .bad s { background: var(--tl-bad); }
@container (max-width: 104px) { .iconed small { display: none; } .iconed svg { display: block; } }
@container (max-width: 84px) { small { letter-spacing: 0.04em; } }
</style>
