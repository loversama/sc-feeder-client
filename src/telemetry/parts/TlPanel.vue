<script setup lang="ts">
/**
 * Widget frame: angled corners, marker, title, hatch, optional tag (the website's VoidPanel).
 * The body is a size container named `w`, so each widget lays itself out for its own box.
 */
withDefaults(defineProps<{ title: string; tag?: string; tone?: 'acc' | 'bad' | 'warn'; flush?: boolean }>(), { tag: '', tone: 'acc', flush: false });
</script>

<template>
  <section class="tl-panel" :class="`t-${tone}`" :aria-label="title">
    <div class="in">
      <header>
        <i class="mk" aria-hidden="true" />
        <h3>{{ title }}</h3>
        <span class="hatch" aria-hidden="true" />
        <span v-if="tag" class="tag">{{ tag }}</span>
        <slot name="actions" />
      </header>
      <div class="body" :class="{ flush }"><div class="w"><slot /></div></div>
    </div>
  </section>
</template>

<style scoped>
.tl-panel { --p: var(--tl-acc); height: 100%; min-width: 0; min-height: 0; display: flex; padding: 1px; background: linear-gradient(180deg, color-mix(in srgb, var(--p) 45%, transparent), var(--tl-line) 46px); clip-path: polygon(var(--tl-cut) 0, 100% 0, 100% calc(100% - var(--tl-cut)), calc(100% - var(--tl-cut)) 100%, 0 100%, 0 var(--tl-cut)); }
.tl-panel.t-bad { --p: var(--tl-bad); }
.tl-panel.t-warn { --p: var(--tl-warn); }
.in { container: p / inline-size; flex: 1; min-width: 0; min-height: 0; display: flex; flex-direction: column; background: var(--tl-panel); clip-path: polygon(var(--tl-cut) 0, 100% 0, 100% calc(100% - var(--tl-cut)), calc(100% - var(--tl-cut)) 100%, 0 100%, 0 var(--tl-cut)); }
header { flex: none; display: flex; align-items: center; gap: 9px; height: 28px; padding: 0 13px 0 14px; overflow: hidden; background: linear-gradient(90deg, color-mix(in srgb, var(--p) 20%, transparent), color-mix(in srgb, var(--p) 5%, transparent)); border-bottom: 1px solid color-mix(in srgb, var(--p) 32%, transparent); }
.mk { flex: none; width: 5px; height: 5px; background: var(--p); transform: rotate(45deg); }
h3 { margin: 0; flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 11.5px; line-height: 1; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: var(--tl-strong); white-space: nowrap; }
.hatch { flex: 1; min-width: 8px; height: 9px; background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--p) 55%, transparent) 0 1.5px, transparent 1.5px 6px); opacity: 0.65; -webkit-mask-image: linear-gradient(90deg, #000, transparent 85%); mask-image: linear-gradient(90deg, #000, transparent 85%); }
.tag { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--p) 60%, var(--tl-strong)); white-space: nowrap; }
.body { --tl-block: 14px; flex: 1; min-width: 0; min-height: 0; padding: 14px; }
.body.flush { padding: 0 0 2px; }
.w { container: w / size; width: 100%; height: 100%; min-width: 0; min-height: 0; }
@container p (max-width: 479px) { .body { --tl-block: 11px; padding: 12px; } .body.flush { padding: 0 0 2px; } }
@container p (max-width: 300px) { h3 { letter-spacing: 0.08em; } .tag { letter-spacing: 0.08em; } }
@container p (max-width: 235px) { .tag { display: none; } }
</style>
