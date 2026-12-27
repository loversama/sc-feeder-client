<script setup lang="ts">
/**
 * Panel with an angled title bar: marker, title, hatch fill, optional right-hand tag.
 * The shared frame of the VOIDLOG visual language (see assets/css/void-ui.css).
 * `tone="bad"` is for damage / alert panels only. Without a title it is a plain angled frame.
 */
import '../parts/frame.css';

withDefaults(
  defineProps<{
    title?: string;
    tag?: string;
    tone?: 'acc' | 'bad' | 'warn' | 'neutral';
    /** No padding in the body (tables, lists, images). */
    flush?: boolean;
    /** Heading element of the title. Pick what fits the page outline. */
    as?: 'h2' | 'h3' | 'h4' | 'div';
  }>(),
  { title: '', tag: '', tone: 'acc', flush: false, as: 'h3' },
);
</script>

<template>
  <section class="void-panel th-panel" :class="`t-${tone}`">
    <div class="void-panel-in th-in">
      <header v-if="title || $slots.title" class="void-panel-h th-head">
        <i class="mk th-mark" aria-hidden="true" />
        <component :is="as" class="ttl th-title"><slot name="title">{{ title }}</slot></component>
        <span class="hatch th-pattern" aria-hidden="true" />
        <span v-if="tag || $slots.tag" class="tag th-tag"><slot name="tag">{{ tag }}</slot></span>
      </header>
      <div class="void-panel-b" :class="{ flush }"><slot /></div>
      <footer v-if="$slots.foot" class="void-panel-f"><slot name="foot" /></footer>
    </div>
  </section>
</template>

<style scoped>
.void-panel {
  --p: var(--tl-acc);
  --frame-mix: 42%;
  --rule-mix: 34%;
  --pattern-opacity: 0.7;
  --cut: var(--tl-cut);
  position: relative;
  min-width: 0;
  display: flex;
  clip-path: var(--th-clip, polygon(var(--cut) 0, 100% 0, 100% calc(100% - var(--cut)), calc(100% - var(--cut)) 100%, 0 100%, 0 var(--cut)));
}
.void-panel.t-bad { --p: var(--tl-bad); }
.void-panel.t-warn { --p: var(--tl-warn); }
.void-panel.t-neutral { --p: var(--tl-dim); }
.void-panel-in {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  clip-path: var(--th-clip, polygon(calc(var(--cut) - 0.5px) 0, 100% 0, 100% calc(100% - var(--cut) + 0.5px), calc(100% - var(--cut) + 0.5px) 100%, 0 100%, 0 calc(var(--cut) - 0.5px)));
}
.void-panel-h { container: p / inline-size; flex: none; display: flex; align-items: center; gap: 9px; height: 30px; padding: 0 12px 0 14px; }
.ttl { flex: 0 0 auto; max-width: 100%; }
.hatch { min-width: 0; }
.tag { flex: 0 1 auto; min-width: 0; }
.void-panel-b { flex: 1; min-width: 0; padding: 14px; display: flex; flex-direction: column; gap: 14px; }
.void-panel-b.flush { padding: 0; gap: 0; }
.void-panel-f { flex: none; border-top: 1px solid var(--tl-line-soft); }
</style>
