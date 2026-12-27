<script setup lang="ts">
/**
 * Widget frame: angled corners, marker, title, hatch, optional tag (the website's VoidPanel).
 * The body is a size container named `w`, so each widget lays itself out for its own box.
 */
import '../parts/frame.css';
import '../../../shared/themes/fonts.css';

withDefaults(defineProps<{ title: string; tag?: string; tone?: 'acc' | 'bad' | 'warn'; flush?: boolean }>(), { tag: '', tone: 'acc', flush: false });
</script>

<template>
  <section class="tl-panel th-panel" :class="`t-${tone}`" :aria-label="title">
    <div class="in th-in">
      <header class="th-head">
        <i class="mk th-mark" aria-hidden="true" />
        <h3 class="th-title">{{ title }}</h3>
        <span class="hatch th-pattern" aria-hidden="true" />
        <span v-if="tag" class="tag th-tag">{{ tag }}</span>
        <slot name="actions" />
      </header>
      <div class="body" :class="{ flush }"><div class="w"><slot /></div></div>
    </div>
  </section>
</template>

<style scoped>
.tl-panel { --p: var(--tl-acc); height: 100%; min-width: 0; min-height: 0; display: flex; clip-path: var(--th-clip, polygon(var(--tl-cut) 0, 100% 0, 100% calc(100% - var(--tl-cut)), calc(100% - var(--tl-cut)) 100%, 0 100%, 0 var(--tl-cut))); }
.tl-panel.t-bad { --p: var(--tl-bad); }
.tl-panel.t-warn { --p: var(--tl-warn); }
.in { container: p / inline-size; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; clip-path: var(--th-clip, polygon(var(--tl-cut) 0, 100% 0, 100% calc(100% - var(--tl-cut)), calc(100% - var(--tl-cut)) 100%, 0 100%, 0 var(--tl-cut))); }
header { flex: none; display: flex; align-items: center; gap: 9px; height: 28px; padding: 0 13px 0 14px; }
h3 { flex: 0 1 auto; }
.hatch { min-width: 8px; }
.tag { flex: none; max-width: 100%; }
.body { --tl-block: 14px; flex: 1; min-width: 0; min-height: 0; padding: 14px; }
.body.flush { padding: 0 0 2px; }
.w { container: w / size; width: 100%; height: 100%; min-width: 0; min-height: 0; }
@container p (max-width: 479px) { .body { --tl-block: 11px; padding: 12px; } .body.flush { padding: 0 0 2px; } }
@container p (max-width: 300px) { h3 { letter-spacing: 0.08em; } .tag { letter-spacing: 0.08em; } }
@container p (max-width: 235px) { .tag { display: none; } }
</style>
