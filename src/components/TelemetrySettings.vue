<script setup lang="ts">
/** Settings → Telemetry & Overlay: game telemetry, sharing, in-game overlay, Game.log diff. */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type { OrgChoice } from '../../shared/overlay/org-tag';
import { MAX_OVERLAY_ORGS, toggleOrg } from '../../shared/overlay/overlay-sections';
import { ElMessage } from 'element-plus';

type Settings = {
  telemetryEnabled: boolean;
  telemetryShare: boolean;
  telemetryShareBalance: boolean;
  overlayEnabled: boolean;
  overlayAlwaysShow: boolean;
  overlayHotkey: string;
  logDiffEnabled: boolean;
  telemetryRecord: boolean;
};

type PartySettings = {
  partyOverlayEnabled: boolean;
  partyOverlaySource: 'org' | 'party';
  partyOverlayOrgTag: string;
  partyOverlayOrgsUnticked: string[];
  partyOverlayShowEmptyOrgs: boolean;
  partyOverlayHotkey: string;
  partyOverlayCompact: boolean;
  partyOverlayScale: number;
  partyOverlayOffsetY: number;
  partyOverlayDisplayId: number;
  partyOverlaySwitchHotkey: string;
};
type DisplayRow = { id: number; label: string; width: number; height: number; primary: boolean };
type PartyStatus = {
  status: string;
  message: string | null;
  source: { scope: string; id: string; label: string } | null;
  /** Member ids are opaque (room-scoped); `code` only arrives for the owner. */
  party: { id: string; name: string; code?: string; ownerId: string; isOwner?: boolean; members: { userId: string; name: string }[] } | null;
  online: number;
  sections?: { source: { scope: string; id: string; label: string }; online: number }[];
  selfId: string | null;
} | null;

type CfgRow = { channel: string; active: boolean; path: string; exists: boolean; enabled: boolean };

const api = (window as any).logMonitorApi;
const settings = ref<Settings | null>(null);
const cfg = ref<{ path: string; exists: boolean; enabled: boolean; channels: CfgRow[] } | null>(null);
const live = ref<any>(null);
const busy = ref(false);
const party = ref<PartySettings | null>(null);
const partyStatus = ref<PartyStatus>(null);
const joinCode = ref('');
const partyBusy = ref(false);
const displays = ref<DisplayRow[]>([]);
const isOwner = computed(() => {
  const p = partyStatus.value?.party;
  return !!p && (p.isOwner ?? (!!partyStatus.value?.selfId && p.ownerId === partyStatus.value.selfId));
});
/** "[VOID] 3 online · [WING] 1 online" (every section), for the status line. */
const liveSummary = computed(() => {
  const st = partyStatus.value;
  const secs = st?.sections?.length ? st.sections : st?.source ? [{ source: st.source, online: st.online }] : [];
  return secs.map((x) => `${x.source.label} ${x.online} online`).join(' · ');
});
const PARTY_PAGE = 'https://voidlog.gg/party';
/** The user's verified orgs from VOIDLOG.GG (null while loading). */
const orgs = ref<OrgChoice[] | null>(null);
const orgsError = ref(false);

/**
 * Editable copies of text and slider settings. Inputs bind these with v-model (so typing and dragging
 * work) and save on change / Enter; after every save they are re-synced from the stored settings.
 * Never bind an el-input to a stored value with only :model-value + @change: Element Plus then
 * throws every keystroke away.
 */
const drafts = reactive({ overlayHotkey: '', partyHotkey: '', switchHotkey: '', scale: 1, offsetY: 18 });
function syncDrafts() {
  if (settings.value) drafts.overlayHotkey = settings.value.overlayHotkey ?? '';
  if (party.value) {
    drafts.partyHotkey = party.value.partyOverlayHotkey ?? '';
    drafts.switchHotkey = party.value.partyOverlaySwitchHotkey ?? '';
    drafts.scale = party.value.partyOverlayScale ?? 1;
    drafts.offsetY = party.value.partyOverlayOffsetY ?? 18;
  }
}
let timer: ReturnType<typeof setInterval> | undefined;

async function load() {
  settings.value = await api.invoke('telemetry:get-settings');
  party.value = await api.invoke('party-overlay:get-settings');
  displays.value = (await api.invoke('party-overlay:displays')) ?? [];
  cfg.value = await api.invoke('telemetry:user-cfg-status');
  syncDrafts();
  void loadOrgs();
}

/** Verified orgs for the checklist (null while loading; [] = none or could not load, see orgsError). */
async function loadOrgs() {
  orgsError.value = false;
  const r = await api.invoke('party-overlay:orgs');
  orgsError.value = !Array.isArray(r);
  orgs.value = Array.isArray(r) ? r : [];
}

/** Enter in a text field commits it (blur fires the input's change event, which saves). */
function blurTarget(e: Event) {
  (e.target as HTMLElement | null)?.blur?.();
}

/** The checklist stores the orgs switched OFF, so orgs joined later are on by default. */
/** "Show test overlay": made-up players for a moment, and whether they were really drawn. */
const overlayTest = ref<{ ok: boolean; text: string } | null>(null);
const testingOverlay = ref(false);
async function testOverlay() {
  testingOverlay.value = true;
  overlayTest.value = null;
  overlayTest.value = await api.invoke('party-overlay:test').catch(() => ({ ok: false, text: 'The test could not run.' }));
  testingOverlay.value = false;
}

const unticked = computed(() => new Set(party.value?.partyOverlayOrgsUnticked ?? []));
async function setOrg(tag: string, on: boolean) {
  await saveParty({ partyOverlayOrgsUnticked: toggleOrg(party.value?.partyOverlayOrgsUnticked ?? [], tag, on) });
}
async function setAllOrgs(on: boolean) {
  await saveParty({ partyOverlayOrgsUnticked: on ? [] : (orgs.value ?? []).map((o) => o.tag) });
}

async function refreshLive() {
  live.value = await api.invoke('telemetry:get-state');
  partyStatus.value = await api.invoke('party-overlay:status');
}

async function saveParty(patch: Partial<PartySettings>) {
  party.value = await api.invoke('party-overlay:set-settings', patch);
  syncDrafts();
}

async function memberAction(action: 'kick' | 'transfer', userId: string, name: string) {
  partyBusy.value = true;
  try {
    const r = await api.invoke('party-overlay:party', { action, userId });
    if (!r?.ok) ElMessage.error(r?.error ?? 'Party action failed');
    else ElMessage.success(action === 'kick' ? `Removed ${name}` : `${name} now owns the party`);
    partyStatus.value = await api.invoke('party-overlay:status');
  } finally {
    partyBusy.value = false;
  }
}

function openPartyPage() {
  void api.invoke('open-external', PARTY_PAGE);
}

async function partyAction(action: 'create' | 'join' | 'leave') {
  partyBusy.value = true;
  try {
    const r = await api.invoke('party-overlay:party', { action, code: action === 'join' ? joinCode.value : undefined });
    if (!r?.ok) ElMessage.error(r?.error ?? 'Party action failed');
    else {
      if (action === 'join') joinCode.value = '';
      if (action !== 'leave' && party.value?.partyOverlaySource !== 'party') await saveParty({ partyOverlaySource: 'party' });
      ElMessage.success(action === 'leave' ? 'Left the party' : r.party?.code ? `Party: ${r.party?.name} (code ${r.party.code})` : `Joined ${r.party?.name}`);
    }
    partyStatus.value = await api.invoke('party-overlay:status');
  } finally {
    partyBusy.value = false;
  }
}

async function rotateCode() {
  partyBusy.value = true;
  try {
    const r = await api.invoke('party-overlay:party', { action: 'rotate' });
    if (!r?.ok) ElMessage.error(r?.error ?? 'Could not change the code');
    else ElMessage.success(`New invite code ${r.party?.code ?? ''}: the old one no longer works`);
    partyStatus.value = await api.invoke('party-overlay:status');
  } finally {
    partyBusy.value = false;
  }
}

async function copyCode(code: string) {
  try {
    await navigator.clipboard.writeText(code);
    ElMessage.success('Invite code copied');
  } catch {
    ElMessage.info(`Invite code: ${code}`);
  }
}

async function save(patch: Partial<Settings>) {
  settings.value = await api.invoke('telemetry:set-settings', patch);
  syncDrafts();
}

async function enableCfg(channel: string = 'all') {
  busy.value = true;
  try {
    const r = await api.invoke('telemetry:enable-user-cfg', channel);
    if (r?.ok) {
      const done = (r.results ?? []).filter((x: any) => x.changed).map((x: any) => x.channel);
      ElMessage.success(done.length ? `Enabled in ${done.join(', ')}. Restart Star Citizen.` : 'Already enabled in user.cfg');
    }
    else ElMessage.error(`Could not update user.cfg: ${r?.error ?? 'unknown error'}`);
    cfg.value = await api.invoke('telemetry:user-cfg-status');
  } finally {
    busy.value = false;
  }
}

async function openRecordings() {
  const r = await api.invoke('telemetry:open-recordings');
  if (r && !r.ok) ElMessage.error(`Could not open ${r.dir}: ${r.error}`);
}

async function exportDiff() {
  const p = await api.invoke('logdiff:export');
  if (p) ElMessage.success(`Report written: ${p}`);
}

async function compareFiles(pickCurrent: boolean) {
  const r = await api.invoke('logdiff:compare-files', { pickCurrent });
  if (r) ElMessage.success(`+${r.counts.added} new · ${r.counts.notSeen} not seen${r.lost.length ? ` · patterns lost: ${r.lost.join(', ')}` : ''}`);
}

onMounted(async () => {
  await load();
  await refreshLive();
  timer = setInterval(refreshLive, 1000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <div>
    <div class="mb-8">
      <h3 class="text-2xl font-bold text-theme-text-white mb-2">Telemetry & Overlay</h3>
      <p class="text-gray-400">Live data from Star Citizen's local telemetry API (5.0+), the in-game debug overlay, and Game.log change tracking.</p>
    </div>

    <div v-if="settings" class="space-y-6">
      <!-- Status -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
        <h4 class="text-lg font-semibold text-theme-text-white mb-2">Status</h4>
        <div v-if="live" class="text-sm text-gray-300 space-y-1 font-mono">
          <div>Telemetry: <b>{{ live.telemetry.status.replace(/_/g, ' ') }}</b> · {{ live.telemetry.address }} · {{ live.telemetry.fps }} fps · {{ live.telemetry.frames }} frames</div>
          <div v-if="live.telemetry.status === 'passphrase_needed'" class="text-amber-400">{{ live.telemetry.lastError }}</div>
          <div v-if="cfg?.channels?.length">Channels: <template v-for="(c, i) in cfg.channels" :key="c.channel"><span :class="c.active ? 'text-green-400' : ''">{{ c.channel }}{{ c.active ? ' (active)' : '' }}</span>{{ i < cfg.channels.length - 1 ? ', ' : '' }}</template></div>
          <div>Game: {{ live.gameRunning ? `StarCitizen running (via ${live.gameDetection?.via ?? 'process check'})` : 'not detected' }}<template v-if="live.gameDetection?.message"> - {{ live.gameDetection.message }}</template> · user.cfg seen in Game.log: {{ live.telemetry.logHints.cfgEnabled === null ? '—' : live.telemetry.logHints.cfgEnabled }}</div>
          <div>Shared: {{ live.sharing.counters.telemetrySnapshots }} snapshots, {{ live.sharing.counters.telemetryEvents }} events · server {{ live.sharing.serverConnected ? 'connected' : 'offline' }}</div>
          <div class="text-gray-500">Schema: {{ live.telemetry.schemaBuild }}</div>
        </div>
      </div>

      <!-- Telemetry -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">Read game telemetry</h4>
          <el-switch :model-value="settings.telemetryEnabled" @change="(v: boolean) => save({ telemetryEnabled: v })" />
        </div>
        <p class="text-gray-400 text-sm">Connects to the game's local API on 127.0.0.1:2942 (no game modification, no memory reading). Star Citizen must have it switched on in user.cfg.</p>
        <div v-for="c in cfg?.channels ?? []" :key="c.channel" class="flex items-center gap-3 text-sm">
          <span class="w-28 shrink-0 font-semibold" :class="c.active ? 'text-green-400' : 'text-gray-300'">{{ c.channel }}</span>
          <span class="text-gray-400 font-mono truncate flex-1">{{ c.path }}</span>
          <span :class="c.enabled ? 'text-green-400' : 'text-orange-400'">{{ c.enabled ? 'enabled' : c.exists ? 'not enabled' : 'no user.cfg' }}</span>
          <el-button size="small" type="primary" :disabled="c.enabled || busy" @click="enableCfg(c.channel)">Enable</el-button>
        </div>
        <div v-if="(cfg?.channels?.length ?? 0) > 1" class="flex justify-end">
          <el-button size="small" :disabled="cfg?.channels.every((c) => c.enabled) || busy" @click="enableCfg('all')">Enable in all channels</el-button>
        </div>
        <p class="text-gray-500 text-xs">Adds <code>server.game.telemetry.enabled=1</code> to each channel's user.cfg, next to its Game.log (a timestamped .bak copy is kept). Channels are detected from your Star Citizen folder (General settings).</p>
      </div>

      <!-- Sharing -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">Share telemetry with VOIDLOG.GG</h4>
          <el-switch :model-value="settings.telemetryShare" @change="(v: boolean) => save({ telemetryShare: v })" />
        </div>
        <p class="text-gray-400 text-sm">Sends a snapshot about once a second (character vitals and state, ship, weapons) plus events such as entering a ship, landing gear, shields down or countermeasures. Force feedback is never sent.</p>
        <div class="flex items-center justify-between">
          <span class="text-theme-text-white">Include aUEC wallet balance</span>
          <el-switch :model-value="settings.telemetryShareBalance" @change="(v: boolean) => save({ telemetryShareBalance: v })" />
        </div>
      </div>

      <!-- Recording -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">Record telemetry to files</h4>
          <el-switch :model-value="settings.telemetryRecord" @change="(v: boolean) => save({ telemetryRecord: v })" />
        </div>
        <p class="text-gray-400 text-sm">Writes what the game's telemetry reports (every change, events, and which fields never carried data) to a <code>.log</code> file per game session, on this PC only, to review accuracy and what a patch changed. The newest 30 files are kept; each is capped at 50 MB. Force feedback is not recorded.</p>
        <div class="flex items-center gap-3 text-sm">
          <span class="text-gray-300 font-mono truncate flex-1">{{ live?.recording?.active ? live.recording.file : 'not recording' }}</span>
          <el-button size="small" @click="openRecordings">Open recordings folder</el-button>
        </div>
      </div>

      <!-- Overlay -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">In-game debug overlay</h4>
          <el-switch :model-value="settings.overlayEnabled" @change="(v: boolean) => save({ overlayEnabled: v })" />
        </div>
        <p class="text-gray-400 text-sm">Bottom-right panel over the game showing all telemetry, what is shared and every event. Click-through. Needs the game in Borderless or Windowed mode (it can't draw over exclusive Fullscreen).</p>
        <div v-if="settings.overlayEnabled && live && !live.gameRunning && !settings.overlayAlwaysShow" class="text-sm text-amber-400">Waiting for Star Citizen to start<template v-if="live.gameDetection?.message"> ({{ live.gameDetection.message }})</template></div>
        <div class="flex items-center justify-between">
          <span class="text-theme-text-white">Show even when the game isn't running</span>
          <el-switch :model-value="settings.overlayAlwaysShow" @change="(v: boolean) => save({ overlayAlwaysShow: v })" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Hide/show hotkey (while enabled)</span>
          <el-input v-model="drafts.overlayHotkey" class="max-w-xs" data-test="overlay-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+O" @change="(v: string) => save({ overlayHotkey: v.trim() })" />
        </div>
      </div>

      <!-- Party / org overlay -->
      <div v-if="party" class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">In-game party / org overlay</h4>
          <el-switch :model-value="party.partyOverlayEnabled" data-test="party-overlay-switch" @change="(v: boolean) => saveParty({ partyOverlayEnabled: v })" />
        </div>
        <p class="text-gray-400 text-sm">MMO-style party list on the right side of the game: names, health and status, with members in the same ship grouped under a ship dial. The order and grouping follow the layout your org (or party owner) sets on voidlog.gg. Click-through; Borderless or Windowed mode only.</p>
        <div class="flex items-center gap-4">
          <el-button size="small" data-test="overlay-test" :loading="testingOverlay" @click="testOverlay">Show test overlay</el-button>
          <span v-if="overlayTest" class="text-sm" :class="overlayTest.ok ? 'text-green-400' : 'text-amber-400'">{{ overlayTest.text }} {{ overlayTest.ok ? 'If you cannot see it over the game, set the game to Borderless.' : '' }}</span>
          <span v-else class="text-gray-400 text-sm">Two made-up players for 15 seconds, also without the game.</span>
        </div>
        <div v-if="party.partyOverlayEnabled && live && !live.gameRunning" class="text-sm text-amber-400">Waiting for Star Citizen to start<template v-if="live.gameDetection?.message"> ({{ live.gameDetection.message }})</template></div>
        <div v-if="party.partyOverlayEnabled && partyStatus" class="text-sm" :class="partyStatus.status === 'live' ? 'text-green-400' : 'text-amber-400'">
          {{ partyStatus.status === 'live' ? `Live: ${liveSummary}` : (partyStatus.message || partyStatus.status) }}
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Show</span>
          <el-radio-group :model-value="party.partyOverlaySource" size="small" @change="(v: any) => saveParty({ partyOverlaySource: v })">
            <el-radio-button value="org">Org</el-radio-button>
            <el-radio-button value="party">Party</el-radio-button>
          </el-radio-group>
        </div>
        <div v-if="party.partyOverlaySource === 'org'" class="space-y-2" data-test="org-list">
          <div class="flex items-center justify-between gap-4">
            <span class="text-theme-text-white">Orgs to show</span>
            <div v-if="orgs && orgs.length" class="flex gap-2">
              <el-button size="small" data-test="orgs-all" @click="setAllOrgs(true)">All</el-button>
              <el-button size="small" data-test="orgs-none" @click="setAllOrgs(false)">None</el-button>
            </div>
          </div>
          <div v-if="orgs === null" class="text-gray-400 text-sm">Loading your orgs…</div>
          <div v-else-if="orgsError" class="text-amber-400 text-sm">Could not load your orgs. <el-button link size="small" @click="loadOrgs">Retry</el-button></div>
          <div v-else-if="!orgs.length" class="text-gray-400 text-sm" data-test="orgs-empty">No verified org membership yet. Verify your RSI profile on voidlog.gg and your orgs appear here.</div>
          <template v-else>
            <el-checkbox
              v-for="o in orgs"
              :key="o.tag"
              class="org-check"
              :data-test="`org-${o.tag}`"
              :model-value="!unticked.has(o.tag)"
              @change="(v: any) => setOrg(o.tag, !!v)"
            >
              {{ o.name ? `[${o.tag}] ${o.name}` : `[${o.tag}]` }}<span v-if="o.primary" class="text-gray-400">&nbsp;· main org</span>
            </el-checkbox>
            <p class="text-gray-500 text-xs">
              Your main org (or the first ticked one, if you untick it) is always shown, with you in it, even when nobody else is online. Another ticked org appears only while at least one of its other members is online, and goes again a little after the last one leaves. You are listed in every org shown; anyone else in several of your orgs is listed once, under the first. Up to {{ MAX_OVERLAY_ORGS }} orgs; orgs you join later are ticked until you untick them.
            </p>
            <div class="flex items-center justify-between gap-4 pt-1">
              <span class="text-theme-text-white">Show orgs with nobody online</span>
              <el-switch :model-value="party.partyOverlayShowEmptyOrgs" data-test="show-empty-orgs" @change="(v: boolean) => saveParty({ partyOverlayShowEmptyOrgs: v })" />
            </div>
            <p class="text-gray-500 text-xs">{{ party.partyOverlayShowEmptyOrgs ? 'On: every ticked org has a section, also when nobody in it is online.' : 'Off: orgs where nobody else is online stay hidden until someone comes on.' }}</p>
          </template>
        </div>
        <div v-else class="space-y-3">
          <div v-if="partyStatus?.party" class="party-box rounded border border-theme-border p-3 space-y-2">
            <div class="flex items-center justify-between gap-4">
              <span class="text-theme-text-white font-semibold">{{ partyStatus.party.name }} · {{ partyStatus.party.members.length }}/10</span>
              <div class="flex gap-2">
                <template v-if="isOwner && partyStatus.party.code">
                  <el-button size="small" @click="copyCode(partyStatus.party.code)">Copy invite code {{ partyStatus.party.code }}</el-button>
                  <el-button size="small" :disabled="partyBusy" title="Make a new code; the old one stops working" @click="rotateCode">New code</el-button>
                </template>
                <span v-else-if="!isOwner" class="text-gray-400 text-sm self-center">Ask the owner for the invite code</span>
                <el-button size="small" :loading="partyBusy" @click="partyAction('leave')">Leave</el-button>
              </div>
            </div>
            <ul class="space-y-1">
              <li v-for="m in partyStatus.party.members" :key="m.userId" class="flex items-center justify-between gap-2 text-sm">
                <span class="text-theme-text-white">
                  {{ m.name }}
                  <span v-if="m.userId === partyStatus.party.ownerId" class="party-tag">Owner</span>
                  <span v-if="m.userId === partyStatus.selfId" class="party-tag you">You</span>
                </span>
                <span v-if="isOwner && m.userId !== partyStatus.selfId" class="flex gap-1">
                  <el-button size="small" text :disabled="partyBusy" @click="memberAction('transfer', m.userId, m.name)">Make owner</el-button>
                  <el-button size="small" text type="danger" :disabled="partyBusy" @click="memberAction('kick', m.userId, m.name)">Remove</el-button>
                </span>
              </li>
            </ul>
            <div class="flex items-center justify-between gap-2 text-sm text-gray-400">
              <span>{{ isOwner ? 'You set the order and which ships are expanded for everyone in the party.' : 'The party owner sets the order.' }}</span>
              <el-button v-if="isOwner" size="small" @click="openPartyPage">Edit order on voidlog.gg</el-button>
            </div>
          </div>
          <div v-if="!partyStatus?.party" class="flex items-center justify-between gap-4">
            <el-button size="small" :loading="partyBusy" @click="partyAction('create')">Create a party</el-button>
            <div class="flex gap-2">
              <el-input :model-value="joinCode" class="w-36 join-code" data-test="join-code" size="small" placeholder="e.g. K7QX4M" maxlength="8" @update:model-value="(v: string) => (joinCode = v.toUpperCase())" />
              <el-button size="small" :loading="partyBusy" :disabled="!joinCode.trim()" @click="partyAction('join')">Join</el-button>
            </div>
          </div>
        </div>
        <div class="flex items-center justify-between">
          <span class="text-theme-text-white">Compact (just for me)</span>
          <el-switch :model-value="party.partyOverlayCompact" @change="(v: boolean) => saveParty({ partyOverlayCompact: v })" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Size</span>
          <el-slider v-model="drafts.scale" class="max-w-xs" :min="0.75" :max="1.5" :step="0.05" @change="(v: any) => saveParty({ partyOverlayScale: Number(v) })" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Distance from top (% of screen)</span>
          <el-slider v-model="drafts.offsetY" class="max-w-xs" :min="0" :max="60" :step="1" @change="(v: any) => saveParty({ partyOverlayOffsetY: Number(v) })" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Display</span>
          <el-select class="max-w-xs" :model-value="party.partyOverlayDisplayId" @change="(v: number) => saveParty({ partyOverlayDisplayId: v })">
            <el-option :value="0" label="Primary display" />
            <el-option v-for="d in displays" :key="d.id" :value="d.id" :label="`${d.label} (${d.width}×${d.height})${d.primary ? ' · primary' : ''}`" />
          </el-select>
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Party / Org switch hotkey</span>
          <el-input v-model="drafts.switchHotkey" class="max-w-xs" data-test="switch-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+Shift+P" @change="(v: string) => saveParty({ partyOverlaySwitchHotkey: v.trim() })" />
        </div>
        <div class="flex items-center justify-between gap-4">
          <span class="text-theme-text-white">Hide/show hotkey (while enabled)</span>
          <el-input v-model="drafts.partyHotkey" class="max-w-xs" data-test="party-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+P" @change="(v: string) => saveParty({ partyOverlayHotkey: v.trim() })" />
        </div>
      </div>

      <!-- Game.log diff -->
      <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border space-y-4">
        <div class="flex items-center justify-between">
          <h4 class="text-lg font-semibold text-theme-text-white">Game.log change tracking</h4>
          <el-switch :model-value="settings.logDiffEnabled" @change="(v: boolean) => save({ logDiffEnabled: v })" />
        </div>
        <p class="text-gray-400 text-sm">Compares the kinds of lines in the current Game.log with the previous one we parsed, and flags parser patterns that stopped matching (useful right after a patch).</p>
        <div v-if="live?.logDiff" class="text-sm text-gray-300 font-mono space-y-1">
          <div>Current: {{ live.logDiff.current.build.fileVersion ?? '?' }} ({{ live.logDiff.current.lines }} lines, {{ live.logDiff.current.signatures }} kinds)</div>
          <div>Previous: <template v-if="live.logDiff.baseline">{{ live.logDiff.baseline.build.fileVersion ?? '?' }} ({{ live.logDiff.baseline.source }})</template><template v-else>none yet</template></div>
          <div v-if="live.logDiff.baseline">+{{ live.logDiff.counts.added }} new · {{ live.logDiff.counts.notSeen }} not seen · {{ live.logDiff.counts.common }} same</div>
          <div v-if="live.logDiff.lostPatterns.length" class="text-red-400">Parser patterns lost: {{ live.logDiff.lostPatterns.map((p: any) => p.name).join(', ') }}</div>
        </div>
        <div class="flex gap-2">
          <el-button size="small" @click="exportDiff">Export full report</el-button>
          <el-button size="small" @click="compareFiles(false)">Compare a log with current…</el-button>
          <el-button size="small" @click="compareFiles(true)">Compare two logs…</el-button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.join-code :deep(input) {
  font-family: ui-monospace, monospace;
  letter-spacing: 0.1em;
}
.join-code :deep(input::placeholder) {
  font-family: inherit;
  letter-spacing: normal;
}
.party-tag {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: #a1a1ae;
  border: 1px solid rgba(255, 255, 255, 0.15);
}
.party-tag.you {
  color: #0b0b0e;
  background: rgb(132, 132, 252);
  border-color: rgb(132, 132, 252);
}
</style>
