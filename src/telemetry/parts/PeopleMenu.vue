<script setup lang="ts">
/** Whose telemetry: yours, or an org mate who is live and shares it. Hidden until there is a choice. */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { IC } from '../../../shared/telemetry/live-model';
import type { TelemetryPerson } from '../../../shared/telemetry/page-types';
import { useTelemetry } from '../useTelemetry';

const { person, openPerson, looking } = useTelemetry();
const people = ref<TelemetryPerson[]>([]);
const open = ref(false);
const root = ref<HTMLElement | null>(null);
const load = async () => {
  people.value = (await window.voidlogTelemetry?.people().catch(() => [])) ?? [];
};
const shown = computed(() => !!person.value || people.value.length > 0);
const pick = (p: TelemetryPerson | null) => {
  open.value = false;
  openPerson(p);
};
const toggle = () => {
  open.value = !open.value;
  if (open.value) void load();
};
const outside = (e: Event) => root.value && !root.value.contains(e.target as Node) && (open.value = false);
const esc = (e: KeyboardEvent) => e.key === 'Escape' && (open.value = false);
watch(looking, (on) => on && void load(), { immediate: true });
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  timer = setInterval(() => looking.value && void load(), 60_000);
  document.addEventListener('pointerdown', outside);
});
onBeforeUnmount(() => {
  clearInterval(timer);
  document.removeEventListener('pointerdown', outside);
});
</script>

<template>
  <div v-if="shown" ref="root" class="pm" @keydown="esc">
    <button type="button" class="b" :aria-expanded="open" aria-haspopup="menu" @click="toggle">
      <svg class="tl-ic" viewBox="0 0 24 24"><path :d="IC.user" /></svg><span>{{ person?.username ?? 'You' }}</span><i :class="{ open }" />
    </button>
    <Teleport to="body">
      <div v-if="open" class="tl pm-list" role="menu" :style="{ top: `${(root?.getBoundingClientRect().bottom ?? 0) + 4}px`, right: `8px` }" @pointerdown.stop @keydown="esc">
        <button type="button" role="menuitem" :class="{ on: !person }" @click="pick(null)"><b>You</b><span>This PC</span></button>
        <button v-for="p in people" :key="p.userId" type="button" role="menuitem" :class="{ on: p.userId === person?.userId }" @click="pick(p)"><b>{{ p.username }}</b><span>{{ p.ship || 'On foot' }}, {{ p.org }}</span></button>
        <p v-if="!people.length">Nobody else is live in your organizations.</p>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.pm { display: flex; }
.b { display: flex; align-items: center; gap: 8px; padding: 0 12px !important; border-left: 1px solid var(--tl-line-soft) !important; font-size: 12.5px !important; font-weight: 600 !important; max-width: 190px; }
.b:hover { background: var(--tl-raise) !important; }
.b span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* the smallest window: the icon alone (the header already names an opened person) */
@container page (max-width: 520px) { .b span { display: none; } }
.b i { width: 6px; height: 6px; border-right: 1.5px solid; border-bottom: 1.5px solid; transform: rotate(45deg) translate(-1px, -1px); }
.b i.open { transform: rotate(225deg); }
.pm-list { position: fixed; z-index: 60; min-width: 240px; max-width: calc(100vw - 16px); max-height: 60vh; overflow-y: auto; padding: 4px; background: var(--tl-raise); border: 1px solid var(--tl-line); box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5); }
.pm-list button { display: flex; flex-direction: column; width: 100%; padding: 7px 12px; text-align: left; }
.pm-list button:hover { background: var(--tl-panel); }
.pm-list button.on { box-shadow: inset 2px 0 0 var(--tl-acc); }
.pm-list b { color: var(--tl-strong); font-weight: 600; }
.pm-list span, .pm-list p { font-size: 12px; color: var(--tl-dim); }
.pm-list p { padding: 8px 12px; }
</style>
