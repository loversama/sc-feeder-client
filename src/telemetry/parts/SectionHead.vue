<script setup lang="ts">
/**
 * A part inside a panel: slashes, plain title and a thin line in one row, no bar and no box of its own. Takes what
 * `TlPanel` takes, so a widget can stand in either.
 */
withDefaults(defineProps<{ title: string; tag?: string; tone?: 'acc' | 'bad' | 'warn' }>(), { tag: '', tone: 'acc' });
</script>

<template>
  <section class="sec" :class="`t-${tone}`" :aria-label="title">
    <header>
      <i aria-hidden="true" />
      <h3>{{ title }}</h3>
      <span class="ln" aria-hidden="true" />
      <span v-if="tag" class="tag">{{ tag }}</span>
    </header>
    <div class="body"><div class="w"><slot /></div></div>
  </section>
</template>

<style scoped>
.sec { --p: var(--tl-acc); height: 100%; min-width: 0; min-height: 0; display: flex; flex-direction: column; }
.sec.t-bad { --p: var(--tl-bad); }
.sec.t-warn { --p: var(--tl-warn); }
header { flex: none; display: flex; align-items: center; gap: 8px; height: 18px; min-width: 0; }
i { flex: none; width: 40px; height: 9px; background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--p) 55%, transparent) 0 1.5px, transparent 1.5px 6px); }
h3 { flex: none; margin: 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; line-height: 1; font-weight: 800; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-strong); }
.ln { flex: 1; min-width: 8px; height: 1px; background: var(--tl-line-soft); }
.tag { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 10px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; color: color-mix(in srgb, var(--p) 60%, var(--tl-strong)); white-space: nowrap; }
.body { flex: 1; min-width: 0; min-height: 0; padding-top: 8px; }
/* narrow: the title before the drawing */
.sec { container: sec / inline-size; } @container sec (max-width: 200px) { header { gap: 6px; } i { width: 14px; } .ln { min-width: 0; } .tag { letter-spacing: 0; } }
.w { container: w / size; width: 100%; height: 100%; min-width: 0; min-height: 0; }
</style>
