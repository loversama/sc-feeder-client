<script setup lang="ts">
/**
 * What a panel has no room for: one line that opens the whole list over the page. Esc, a click elsewhere or a second
 * click closes it (the browser's own popover, so keyboard and finger work and no panel cuts it off).
 */
import { ref } from 'vue';

defineProps<{ label: string; title: string }>();
const id = `more-${Math.random().toString(36).slice(2, 8)}`;
const button = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
/** Beside the line that opened it, inside the window. */
function place(e: Event): void {
  if ((e as Event & { newState?: string }).newState !== 'open' || !button.value || !list.value) return;
  const r = button.value.getBoundingClientRect();
  const s = list.value.style;
  s.left = `${Math.max(8, Math.min(r.left, window.innerWidth - 336))}px`;
  s.bottom = `${Math.max(8, Math.min(window.innerHeight - r.top + 4, window.innerHeight - 200))}px`;
}
</script>

<template>
  <button ref="button" type="button" class="more" :popovertarget="id"><slot name="line">{{ label }}</slot></button>
  <div :id="id" ref="list" popover class="pop" :aria-label="title" @beforetoggle="place">
    <h4 class="tl-sub">{{ title }}</h4>
    <slot />
  </div>
</template>

<style scoped>
.more { display: flex; align-items: baseline; gap: 8px; width: 100%; padding: 0; border: 0; border-bottom: 1px solid var(--tl-line-soft); background: none; color: var(--tl-acc); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.more:hover, .more:focus-visible { background: color-mix(in srgb, var(--tl-acc) 16%, transparent); }
.pop { position: fixed; inset: auto; margin: 0; width: 320px; max-width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow: auto; padding: 8px 12px; border: 1px solid var(--tl-line); background: var(--tl-panel); color: var(--tl-text); }
@media (pointer: coarse) { .more { min-height: 44px; align-items: center; } }
</style>
