<script setup lang="ts">
/** Settings → Telemetry & Overlay: VOIDLOG displays on this PC (the iCUE widgets), adding and removing them. */
import { onMounted, onUnmounted, ref } from 'vue';
import type { DisplayState } from '../../../shared/display/protocol';
import SettingsCard from './SettingsCard.vue';
import SettingRow from './SettingRow.vue';

const api = (window as any).logMonitorApi;
const s = ref<DisplayState | null>(null);
let timer: ReturnType<typeof setInterval> | undefined;
/** A row that has just moved under the pointer is not the one that was meant. */
const SETTLE_MS = 700;
let movedAt = 0;
const rows = (x: DisplayState | null) => [...(x?.displays ?? []).map((d) => d.id), ...(x?.waiting ?? []).map((w) => `w${w.id}`)];

async function call(channel: string, arg?: unknown): Promise<void> {
  const next: DisplayState | null = await api.invoke(channel, arg).catch(() => s.value);
  const before = rows(s.value), after = rows(next);
  if (before.some((id, i) => after.includes(id) && after[i] !== id)) movedAt = Date.now();
  s.value = next;
}
function press(channel: string, arg: unknown): void {
  if (Date.now() - movedAt > SETTLE_MS) void call(channel, arg);
}
onMounted(() => {
  void call('displays:state');
  timer = setInterval(() => void call('displays:state'), 1000);
});
onUnmounted(() => {
  clearInterval(timer);
  if (s.value?.pairing) void api.invoke('displays:pair', false).catch(() => undefined);
});
const day = (at: number) => new Date(at).toLocaleDateString();
</script>

<template>
  <SettingsCard v-if="s" title="Displays on this PC" anchor="displays" description="Shows your telemetry, org, party and body cams in the VOIDLOG widgets for Corsair iCUE and on other displays you add. A display only reads, unless you let it see and set your route and markers. Its routes work like those from the Map page, automatic /showlocation included.">
    <template #action>
      <el-switch :model-value="s.on" data-test="displays-switch" aria-label="Displays on this PC" @change="(v: boolean) => call('displays:on', v)" />
    </template>
    <template v-if="s.on">
      <p v-if="s.problem" class="s-bad">{{ s.problem }}</p>
      <SettingRow v-for="d in s.displays" :key="d.id" :label="d.name" :help="`${d.connected ? 'Connected' : 'Not connected'} · added ${day(d.addedAt)}`">
        <label class="acts"><span>Route and markers</span><el-switch size="small" :model-value="d.acts" :aria-label="`${d.name} may see and set your route and markers`" @change="(on: boolean) => press('displays:may', { id: d.id, what: 'acts', on })" /></label>
        <label v-if="s.admin" class="acts"><span>Everyone (admin)</span><el-switch size="small" :model-value="d.everyone" :aria-label="`${d.name} may show the admin map list`" @change="(on: boolean) => press('displays:may', { id: d.id, what: 'everyone', on })" /></label>
        <el-button size="small" @click="press('displays:remove', d.id)">Remove</el-button>
      </SettingRow>
      <SettingRow v-for="w in s.waiting" :key="w.id" :label="`${w.name} shows ${w.code}`">
        <el-button size="small" type="primary" @click="press('displays:allow', w.id)">Allow</el-button>
      </SettingRow>
      <p v-if="s.pairing && !s.waiting.length && !s.problem" class="s-note">Waiting for a widget…</p>
      <div class="s-actions">
        <el-button size="small" data-test="displays-add" @click="call('displays:pair', !s.pairing)">{{ s.pairing ? 'Done' : 'Add a display' }}</el-button>
        <span v-if="s.waiting.length" class="s-note">Allow only the number you see on your display.</span>
      </div>
    </template>
  </SettingsCard>
</template>

<style scoped>
.acts { display: inline-flex; align-items: center; gap: 8px; margin-right: 16px; font-size: 13px; cursor: pointer; }
</style>
