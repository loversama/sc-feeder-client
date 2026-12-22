<script setup lang="ts">
/**
 * Panel with an angled title bar: marker, title, hatch fill, optional right-hand tag.
 * The shared frame of the VOIDLOG visual language (see assets/css/void-ui.css).
 * `tone="bad"` is for damage / alert panels only. Without a title it is a plain angled frame.
 */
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
  <section class="void-panel" :class="`t-${tone}`">
    <div class="void-panel-in">
      <header v-if="title || $slots.title" class="void-panel-h">
        <i class="mk" aria-hidden="true" />
        <component :is="as" class="ttl"><slot name="title">{{ title }}</slot></component>
        <span class="hatch" aria-hidden="true" />
        <span v-if="tag || $slots.tag" class="tag"><slot name="tag">{{ tag }}</slot></span>
      </header>
      <div class="void-panel-b" :class="{ flush }"><slot /></div>
      <footer v-if="$slots.foot" class="void-panel-f"><slot name="foot" /></footer>
    </div>
  </section>
</template>

<style scoped>
.void-panel {
  --p-acc: var(--tl-acc);
  --cut: 10px;
  position: relative;
  min-width: 0;
  display: flex;
  padding: 1px;
  background: linear-gradient(180deg, color-mix(in srgb, var(--p-acc) 42%, transparent), var(--tl-line) 46px);
  clip-path: polygon(var(--cut) 0, 100% 0, 100% calc(100% - var(--cut)), calc(100% - var(--cut)) 100%, 0 100%, 0 var(--cut));
}
.void-panel.t-bad { --p-acc: var(--tl-bad); }
.void-panel.t-warn { --p-acc: var(--tl-warn); }
.void-panel.t-neutral { --p-acc: var(--tl-dim); }
.void-panel-in {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  background: var(--tl-panel);
  clip-path: polygon(calc(var(--cut) - 0.5px) 0, 100% 0, 100% calc(100% - var(--cut) + 0.5px), calc(100% - var(--cut) + 0.5px) 100%, 0 100%, 0 calc(var(--cut) - 0.5px));
}
.void-panel-h {
  flex: none;
  display: flex;
  align-items: center;
  gap: 9px;
  height: 30px;
  padding: 0 12px 0 14px;
  overflow: hidden;
  background: linear-gradient(90deg, color-mix(in srgb, var(--p-acc) 20%, transparent), color-mix(in srgb, var(--p-acc) 5%, transparent));
  border-bottom: 1px solid color-mix(in srgb, var(--p-acc) 34%, transparent);
}
.mk { flex: none; width: 5px; height: 5px; background: var(--p-acc); transform: rotate(45deg); }
.ttl { margin: 0; flex: 0 0 auto; max-width: 100%; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 11.5px; line-height: 1; font-weight: 800; letter-spacing: 0.2em; text-transform: uppercase; color: #fff; white-space: nowrap; }
.hatch {
  flex: 1;
  min-width: 0;
  height: 9px;
  background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--p-acc) 55%, transparent) 0 1.5px, transparent 1.5px 6px);
  opacity: 0.7;
  mask-image: linear-gradient(90deg, #000, transparent 85%);
  -webkit-mask-image: linear-gradient(90deg, #000, transparent 85%);
}
.tag { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: color-mix(in srgb, var(--p-acc) 60%, #fff); white-space: nowrap; }
.void-panel-b { flex: 1; min-width: 0; padding: 14px; display: flex; flex-direction: column; gap: 14px; }
.void-panel-b.flush { padding: 0; gap: 0; }
.void-panel-f { flex: none; border-top: 1px solid var(--tl-line-soft); }
</style>
