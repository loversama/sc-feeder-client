<script setup lang="ts">
/** Settings > About: what changed in each version, as published with the releases. */
import { computed, onMounted, ref } from 'vue';
import type { ReleaseNotes } from '../../shared/release-notes';
import { releaseFor, withOwnNotes } from '../../shared/whats-new';
import SettingsCard from './settings/SettingsCard.vue';

const props = defineProps<{ version: string }>();
const api = (window as any).logMonitorApi;
const releases = ref<ReleaseNotes[] | null>(null);
const loading = ref(true);
/** The app's own notes are there without a connection; the older ones come from GitHub. */
const all = computed(() => withOwnNotes(releases.value ?? [], props.version));
const page = computed(() => !!window.voidlogWhatsNew && !!releaseFor(props.version));
const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

async function load() {
  loading.value = true;
  releases.value = (await api.invoke('updates:releases').catch(() => null)) ?? null;
  loading.value = false;
}
const openPage = () => void window.voidlogWhatsNew?.open();
onMounted(load);
</script>

<template>
  <SettingsCard title="What's new" anchor="changelog">
    <el-button v-if="page" class="open" data-test="open-whats-new" @click="openPage">Show the page for {{ releaseFor(version)?.version }}</el-button>
    <p v-if="loading && !all.length" class="note" role="status">Loading the release notes…</p>
    <div v-else-if="!all.length" class="note" role="status">
      <p>The release notes could not be loaded. Check your internet connection.</p>
      <el-button @click="load">Try again</el-button>
    </div>
    <div v-else class="log" tabindex="0" role="region" aria-label="Release notes" data-test="changelog">
      <section v-for="r in all" :key="r.version">
        <h4><span class="s-mono">{{ r.version }}</span><span v-if="r.version === version" class="here">Installed</span><time :datetime="r.publishedAt">{{ day(r.publishedAt) }}</time></h4>
        <template v-for="(l, i) in r.lines" :key="i">
          <h5 v-if="l.kind === 'heading'">{{ l.text }}</h5>
          <p v-else :class="{ item: l.kind === 'item' }">{{ l.text }}</p>
        </template>
      </section>
      <p v-if="!loading && !releases?.length" class="more">Older versions could not be loaded. <el-button link @click="load">Try again</el-button></p>
    </div>
  </SettingsCard>
</template>

<style scoped>
.open { margin-bottom: 12px; }
.more { margin-top: 14px; color: var(--th-faint, #a3a3a3); }
.note { margin: 0; color: var(--th-faint, #a3a3a3); font-size: 13px; }
.note p { margin: 0 0 10px; }
.log { max-height: 320px; overflow-y: auto; padding-right: 10px; font-size: 13px; line-height: 1.5; color: var(--th-dim, #c9c9c9); }
.log:focus-visible { outline: 2px solid var(--th-acc, rgb(99, 99, 247)); outline-offset: 2px; }
section + section { margin-top: 16px; padding-top: 14px; border-top: 1px solid var(--th-line, #2e2e2e); }
h4 { display: flex; align-items: baseline; gap: 10px; margin: 0 0 6px; font-size: 14px; color: var(--th-strong, #fff); }
h4 time { margin-left: auto; font-size: 12px; font-weight: 400; color: var(--th-faint, #8a8a8a); }
.here { font-size: 11px; font-weight: 600; color: var(--th-acc, rgb(140, 140, 250)); }
h5 { margin: 10px 0 4px; font-size: 13px; color: var(--th-text, #e5e5e5); }
p { margin: 0 0 4px; overflow-wrap: anywhere; }
p.item { position: relative; padding-left: 14px; }
p.item::before { content: ''; position: absolute; left: 2px; top: 0.65em; width: 4px; height: 4px; background: #737373; }
</style>
