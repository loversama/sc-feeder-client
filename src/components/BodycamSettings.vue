<script setup lang="ts">
/** Settings -> Body-cam: optional, opt-in screenshots of the Star Citizen window shared with chosen orgs. */
import SettingsCard from './settings/SettingsCard.vue';
import SettingRow from './settings/SettingRow.vue';
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';

type Settings = { enabled: boolean; intervalSec: number; orgs: string[]; allowLive: boolean; party?: boolean; partyLive?: boolean };
type Live = { state: string; viewers: number; framesSent: number; detail?: string };
type Status = { state: string; detail?: string; lastSentAt: number | null; framesSent: number; lastBytes: number | null };
type Info = {
  settings: Settings;
  /** The player used "Stop sharing everything" on voidlog.gg (this app switched itself off). */
  stoppedOnWebsite?: boolean;
  /** Something was switched off and the server has not confirmed it yet. */
  offNotConfirmed?: boolean;
  /** "My party" is on here but the server does not have it. */
  partyNotShared?: boolean;
  status: Status;
  live?: Live;
  gameRunning: boolean;
  online: boolean;
  server: { ok?: boolean; enabled?: boolean; availableOrgs?: string[] } | null;
};

const api = (window as any).logMonitorApi;
const info = ref<Info | null>(null);
const busy = ref(false);
let timer: ReturnType<typeof setInterval> | undefined;
const offs: unknown[] = [];
type DiagStep = { step: string; ok: boolean; found: boolean; detail: string; durationMs?: number };
const diag = ref<{ steps: DiagStep[]; summary: string } | null>(null);
const diagBusy = ref(false);

async function diagnose() {
  diagBusy.value = true;
  try {
    diag.value = await api.invoke('bodycam:diagnose');
  } catch (err) {
    diag.value = { steps: [], summary: `Diagnose failed: ${(err as Error).message}` };
  } finally {
    diagBusy.value = false;
  }
}

const STATE_TEXT: Record<string, string> = {
  off: 'Not sharing',
  sharing: 'Sharing',
  unavailable: 'Not available',
  'game-not-running': 'Waiting for Star Citizen to start',
  'window-not-found': 'Game window not found (is it minimised?)',
  'blank-frame': 'Skipped a blank picture (loading or black screen)',
  offline: 'Not connected to VOIDLOG.GG',
  rejected: 'The server did not accept the frame',
  error: 'Capture error',
};

const settings = computed(() => info.value?.settings ?? null);
/** Slider position while dragging (v-model); saved on release and re-synced from the stored setting. */
const intervalDraft = ref(15);
watch(() => settings.value?.intervalSec, (v) => {
  if (typeof v === 'number') intervalDraft.value = v;
}, { immediate: true });
const serverOff = computed(() => info.value?.server?.enabled === false);
const available = computed(() => info.value?.server?.availableOrgs ?? []);
const statusText = computed(() => {
  const s = info.value?.status;
  if (!s) return '';
  if (s.state === 'unavailable' && s.detail) return s.detail; // a full sentence
  if (s.detail?.startsWith("Couldn't")) return s.detail; // e.g. "Couldn't verify the game window — screenshots paused"
  return (STATE_TEXT[s.state] ?? s.state) + (s.detail ? ` (${s.detail})` : '');
});
const lastSent = computed(() => {
  const t = info.value?.status.lastSentAt;
  return t ? `${Math.max(0, Math.round((Date.now() - t) / 1000))} s ago` : 'never';
});

async function load() {
  info.value = await api.invoke('bodycam:get');
}

async function save(patch: Partial<Settings>) {
  busy.value = true;
  try {
    const r = await api.invoke('bodycam:set-settings', JSON.parse(JSON.stringify(patch))); // a copy: a list of Vue's cannot be sent
    if (info.value) info.value = { ...info.value, settings: r.settings, status: r.status };
    await load();
  } catch (err) {
    console.error('[bodycam] not saved:', (err as Error).message);
    ElMessage.error(`Could not save: ${(err as Error).message}`);
  } finally {
    busy.value = false;
  }
}

const audience = computed(() => [...(settings.value?.orgs ?? []), ...(settings.value?.party ? ['your party'] : [])]);
const liveOn = computed(() => (!!settings.value?.allowLive && !!settings.value.orgs.length) || (!!settings.value?.party && !!settings.value.partyLive));

function toggle(on: boolean) {
  if (on && !audience.value.length) {
    // pick every org the user can share with by default only when there is exactly one
    const a = available.value;
    void save({ enabled: true, orgs: a.length === 1 ? [a[0]] : [] });
    if (a.length !== 1) ElMessage.info('Choose which org(s) may see your screenshots to start sharing.');
    return;
  }
  void save({ enabled: on });
}

onMounted(async () => {
  offs.push(api.onIpcMessage?.('bodycam:settings-changed', load), api.onIpcMessage?.('bodycam:live-status', load));
  await load();
  timer = setInterval(load, 3000);
});
onUnmounted(() => {
  clearInterval(timer);
  for (const off of offs) if (typeof off === 'function') off();
});
</script>

<template>
  <SettingsCard v-if="settings" title="Share game screenshots" anchor="bodycam">
    <template #action>
      <el-switch :model-value="settings.enabled" :disabled="busy || serverOff" aria-label="Share game screenshots" @change="toggle" />
    </template>
    <template #description>Small pictures of the Star Citizen window only, never your screen. Only the newest is kept, for about two minutes.</template>

    <p v-if="info?.stoppedOnWebsite && !settings.enabled" class="s-warn" data-test="bodycam-stopped-on-website">
      You stopped sharing on voidlog.gg, so it is off here too. Switch it on above to share again.
    </p>
    <p v-if="info?.offNotConfirmed" class="s-warn" role="status" data-test="bodycam-off-pending">Not switched off yet, trying again.</p>
    <p v-if="info?.partyNotShared && settings.enabled" class="s-warn" data-test="bodycam-party-not-shared">Your party can't see your pictures. Switch My party off and on again.</p>
    <p v-if="serverOff" class="s-warn">Body-cam is not enabled on the VOIDLOG.GG server yet.</p>

    <SettingRow v-if="settings.enabled" label="My party">
      <el-switch :model-value="!!settings.party" :disabled="busy || serverOff" aria-label="Show my screenshots to my party" @change="(v: boolean) => save(v ? { party: true } : { party: false, partyLive: false })" />
    </SettingRow>

    <template v-if="settings.enabled || available.length">
      <SettingRow label="Orgs" stack>
        <template v-if="info?.online && !available.length" #help>You are not a verified member of any org on VOIDLOG.GG.</template>
        <template v-else-if="!info?.online" #help>Sign in and connect to VOIDLOG.GG to choose orgs.</template>
        <el-select
          :model-value="settings.orgs"
          multiple
          placeholder="Choose org(s)"
          :disabled="busy || serverOff || !available.length"
          @change="(v: string[]) => save({ orgs: v })"
        >
          <el-option v-for="o in available" :key="o" :label="o" :value="o" />
        </el-select>
      </SettingRow>
      <SettingRow :label="`A picture every ${intervalDraft} s`">
        <el-slider v-model="intervalDraft" :min="5" :max="60" :step="5" :disabled="busy" @change="(v: number) => save({ intervalSec: v })" />
      </SettingRow>
    </template>

    <template v-if="settings.enabled && audience.length">
      <SettingRow v-if="settings.orgs.length" label="Live view for my orgs" help="About 5 pictures a second, only while someone watches.">
        <el-switch :model-value="settings.allowLive" :disabled="busy || serverOff" aria-label="Live view for my orgs" @change="(v: boolean) => save({ allowLive: v })" />
      </SettingRow>
      <SettingRow v-if="settings.party" label="Live view for my party" help="About 5 pictures a second, only while someone watches.">
        <el-switch :model-value="!!settings.partyLive" :disabled="busy || serverOff" aria-label="Live view for my party" @change="(v: boolean) => save({ partyLive: v })" />
      </SettingRow>
      <div v-if="liveOn" class="bc-line">
        <span class="bc-dot" :class="info?.live?.state === 'live' ? 'live' : ''" />
        <span>{{ info?.live?.state === 'live' ? `LIVE - being watched by ${info.live.viewers}` : info?.live?.detail && info.live.detail !== info?.status?.detail ? `Not live: ${info.live.detail}` : info?.status?.state === 'unavailable' ? 'Not live' : 'Not live: nobody is watching' }}</span>
      </div>
      <div class="s-inset bc-line">
        <span class="bc-dot" :class="info?.status.state === 'sharing' ? 'on' : ''" />
        <div>
          <div class="bc-strong">{{ info?.status.state === 'sharing' ? `Sharing with ${audience.join(', ')}` : statusText }}</div>
          <div class="s-note">
            Last frame: {{ lastSent }}<template v-if="info?.status.lastBytes"> · {{ Math.round(info.status.lastBytes / 1024) }} KB</template>
            · {{ info?.status.framesSent ?? 0 }} sent this session
          </div>
        </div>
      </div>
    </template>

    <template v-if="settings.enabled">
      <div class="s-actions">
        <el-button size="small" :loading="diagBusy" @click="diagnose">Diagnose</el-button>
        <span class="s-note">Checks, once, whether VOIDLOG can see the game and its window.</span>
      </div>
      <div v-if="diag" class="s-inset bc-diag">
        <div class="bc-strong">{{ diag.summary }}</div>
        <div v-for="st in diag.steps" :key="st.step" class="bc-step">
          <span :class="!st.ok ? 's-bad' : st.found ? 's-ok' : 's-warn'">{{ !st.ok ? 'ERROR' : st.found ? 'OK' : 'NO' }}</span>
          <span class="s-muted">{{ st.step }}</span>
          <span>{{ st.detail }}<template v-if="st.durationMs !== undefined"> ({{ st.durationMs }} ms)</template></span>
        </div>
      </div>
    </template>
  </SettingsCard>
</template>

<style scoped>
.bc-line { display: flex; align-items: center; gap: 10px; font-size: 13px; }
.bc-dot { flex: none; width: 10px; height: 10px; border-radius: 50%; background: #6b6b75; }
.bc-dot.on { background: #4ade80; animation: bc-pulse 1.6s ease-in-out infinite; }
.bc-dot.live { background: #ef4444; animation: bc-pulse 1.6s ease-in-out infinite; }
@keyframes bc-pulse { 50% { opacity: 0.45; } }
.bc-strong { color: var(--th-strong, #fff); }
.bc-diag { font-size: 12px; }
.bc-step { display: grid; grid-template-columns: 44px 110px minmax(0, 1fr); gap: 8px; margin-top: 4px; }
</style>
