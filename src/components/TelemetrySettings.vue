<script setup lang="ts">
/** Settings → Telemetry & Overlay: game telemetry, sharing, in-game overlay, Game.log diff. */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type { OrgChoice } from '../../shared/overlay/org-tag';
import { MAX_OVERLAY_ORGS, toggleOrg } from '../../shared/overlay/overlay-sections';
import { ElMessage } from 'element-plus';
import SettingsCard from './settings/SettingsCard.vue';
import SettingRow from './settings/SettingRow.vue';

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
  party: { id: string; name: string; source?: 'game' | 'code'; max?: number; code?: string; ownerId: string; isOwner?: boolean; members: { userId: string; name: string }[] } | null;
  online: number;
  sections?: { source: { scope: string; id: string; label: string }; online: number }[];
  selfId: string | null;
} | null;

type CfgRow = { channel: string; active: boolean; path: string; exists: boolean; enabled: boolean };

const api = (window as any).logMonitorApi;
/** Linux on native Wayland: why in-game overlays and hotkeys will probably not work (null when they work). */
const displayBlock = ref<string | null>(null);
/** A long path as its last folder and file (…\\LIVE\\user.cfg); the whole path is on hover. */
const shortPath = (p: string) => {
  const parts = String(p ?? '').split(/[\\/]+/).filter(Boolean);
  return parts.length > 2 ? `…\\${parts.slice(-2).join('\\')}` : String(p ?? '');
};
const settings = ref<Settings | null>(null);
const cfg = ref<{ path: string; exists: boolean; enabled: boolean; channels: CfgRow[] } | null>(null);
const live = ref<any>(null);
const busy = ref(false);
const party = ref<PartySettings | null>(null);
const partyStatus = ref<PartyStatus>(null);
const joinCode = ref('');
const partyBusy = ref(false);
const displays = ref<DisplayRow[]>([]);
/** The in-game party: nobody owns it, it has no code, and it is changed in the game. */
const inGame = computed(() => partyStatus.value?.party?.source === 'game');
const isOwner = computed(() => {
  const p = partyStatus.value?.party;
  return !!p && !inGame.value && (p.isOwner ?? (!!partyStatus.value?.selfId && p.ownerId === partyStatus.value.selfId));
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
  const wasInGame = inGame.value;
  partyBusy.value = true;
  try {
    const r = await api.invoke('party-overlay:party', { action, code: action === 'join' ? joinCode.value : undefined });
    if (!r?.ok) ElMessage.error(r?.error ?? 'Party action failed');
    else {
      if (action === 'join') joinCode.value = '';
      if (action !== 'leave' && party.value?.partyOverlaySource !== 'party') await saveParty({ partyOverlaySource: 'party' });
      ElMessage.success(action === 'leave' ? (wasInGame ? 'Hidden from VOIDLOG until you join a party in the game again' : 'Left the party') : r.party?.code ? `Party: ${r.party?.name} (code ${r.party.code})` : `Joined ${r.party?.name}`);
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
  api.invoke('app:display-info').then((d: { overlaysWork?: boolean; reason?: string | null } | null) => { displayBlock.value = d && d.overlaysWork === false ? d.reason ?? null : null; }).catch(() => {});
  await load();
  await refreshLive();
  timer = setInterval(refreshLive, 1000);
});
onUnmounted(() => clearInterval(timer));
</script>

<template>
  <div v-if="settings" class="tele">
    <!-- Status -->
    <SettingsCard title="Status" anchor="telemetry-status">
      <dl v-if="live" class="s-kv s-mono">
        <dt>Telemetry</dt>
        <dd>
          <b>{{ live.telemetry.status.replace(/_/g, ' ') }}</b> · {{ live.telemetry.address }} · {{ live.telemetry.fps }} fps · {{ live.telemetry.frames }} frames
          <div v-if="live.telemetry.status === 'passphrase_needed'" class="s-warn">{{ live.telemetry.lastError }}</div>
        </dd>
        <template v-if="cfg?.channels?.length">
          <dt>Channels</dt>
          <dd><template v-for="(c, i) in cfg.channels" :key="c.channel"><span :class="c.active ? 's-ok' : ''">{{ c.channel }}{{ c.active ? ' (active)' : '' }}</span>{{ i < cfg.channels.length - 1 ? ', ' : '' }}</template></dd>
        </template>
        <dt>Game</dt>
        <dd>{{ live.gameRunning ? `StarCitizen running (via ${live.gameDetection?.via ?? 'process check'})` : 'not detected' }}<template v-if="live.gameDetection?.message"> - {{ live.gameDetection.message }}</template> · user.cfg seen in Game.log: {{ live.telemetry.logHints.cfgEnabled === null ? '—' : live.telemetry.logHints.cfgEnabled }}</dd>
        <dt>Shared</dt>
        <dd>{{ live.sharing.counters.telemetrySnapshots }} snapshots, {{ live.sharing.counters.telemetryEvents }} events · server {{ live.sharing.serverConnected ? 'connected' : 'offline' }}</dd>
        <dt>Schema</dt>
        <dd class="s-muted">{{ live.telemetry.schemaBuild }}</dd>
      </dl>
      <p v-else class="s-note">Waiting for the first reading…</p>
    </SettingsCard>

    <!-- Telemetry -->
    <SettingsCard title="Read game telemetry" anchor="telemetry-read" description="Connects to the game's local API on 127.0.0.1:2942 (no game modification, no memory reading). Star Citizen must have it switched on in user.cfg.">
      <template #action>
        <el-switch :model-value="settings.telemetryEnabled" aria-label="Read game telemetry" @change="(v: boolean) => save({ telemetryEnabled: v })" />
      </template>
      <div v-if="cfg?.channels?.length" class="cfg-list">
        <div v-for="c in cfg?.channels ?? []" :key="c.channel" class="cfg-row">
          <span class="cfg-name" :class="c.active ? 's-ok' : ''">{{ c.channel }}</span>
          <span class="cfg-path s-mono" :title="c.path">{{ shortPath(c.path) }}</span>
          <span v-if="c.enabled" class="cfg-state s-ok" data-test="cfg-enabled"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4 4L19 7" /></svg>Enabled</span>
          <template v-else>
            <span class="cfg-state s-warn">{{ c.exists ? 'Not enabled' : 'No user.cfg yet' }}</span>
            <el-button size="small" type="primary" :disabled="busy" @click="enableCfg(c.channel)">Enable</el-button>
          </template>
        </div>
      </div>
      <div v-if="(cfg?.channels?.length ?? 0) > 1" class="s-actions">
        <el-button size="small" :disabled="cfg?.channels.every((c) => c.enabled) || busy" @click="enableCfg('all')">Enable in all channels</el-button>
      </div>
      <p class="s-note">Adds <code>server.game.telemetry.enabled=1</code> to each channel's user.cfg, next to its Game.log (a timestamped .bak copy is kept). Channels are detected from your Star Citizen folder (General settings).</p>
    </SettingsCard>

    <!-- Sharing -->
    <SettingsCard title="Share telemetry with VOIDLOG.GG" anchor="telemetry-share" description="Sends a snapshot about once a second (character vitals and state, ship, weapons) plus events such as entering a ship, landing gear, shields down or countermeasures. Force feedback is never sent.">
      <template #action>
        <el-switch :model-value="settings.telemetryShare" aria-label="Share telemetry with VOIDLOG.GG" @change="(v: boolean) => save({ telemetryShare: v })" />
      </template>
      <SettingRow label="Include aUEC wallet balance">
        <el-switch :model-value="settings.telemetryShareBalance" aria-label="Include aUEC wallet balance" @change="(v: boolean) => save({ telemetryShareBalance: v })" />
      </SettingRow>
    </SettingsCard>

    <!-- Recording -->
    <SettingsCard title="Record telemetry to files" anchor="telemetry-record">
      <template #action>
        <el-switch :model-value="settings.telemetryRecord" aria-label="Record telemetry to files" @change="(v: boolean) => save({ telemetryRecord: v })" />
      </template>
      <template #description>Writes what the game's telemetry reports (every change, events, and which fields never carried data) to a <code>.log</code> file per game session, on this PC only, to review accuracy and what a patch changed. The newest 30 files are kept; each is capped at 50 MB. Force feedback is not recorded.</template>
      <SettingRow>
        <template #label><span class="s-mono rec-file" :title="live?.recording?.active ? live.recording.file : ''">{{ live?.recording?.active ? shortPath(live.recording.file) : 'not recording' }}</span></template>
        <el-button size="small" @click="openRecordings">Open recordings folder</el-button>
      </SettingRow>
    </SettingsCard>

    <!-- Overlay -->
    <SettingsCard title="In-game debug overlay" anchor="debug-overlay" description="Bottom-right panel over the game showing all telemetry, what is shared and every event. Click-through. Needs the game in Borderless or Windowed mode (it can't draw over exclusive Fullscreen).">
      <template #action>
        <el-switch :model-value="settings.overlayEnabled" aria-label="In-game debug overlay" @change="(v: boolean) => save({ overlayEnabled: v })" />
      </template>
      <p v-if="displayBlock" class="s-warn" data-test="overlay-wayland-reason">{{ displayBlock }}</p>
      <p v-if="settings.overlayEnabled && live && !live.gameRunning && !settings.overlayAlwaysShow" class="s-warn">Waiting for Star Citizen to start<template v-if="live.gameDetection?.message"> ({{ live.gameDetection.message }})</template></p>
      <SettingRow label="Show even when the game isn't running">
        <el-switch :model-value="settings.overlayAlwaysShow" aria-label="Show even when the game isn't running" @change="(v: boolean) => save({ overlayAlwaysShow: v })" />
      </SettingRow>
      <SettingRow label="Hide/show hotkey" help="While the overlay is enabled.">
        <el-input v-model="drafts.overlayHotkey" class="hotkey" data-test="overlay-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+O" @change="(v: string) => save({ overlayHotkey: v.trim() })" />
      </SettingRow>
    </SettingsCard>

    <!-- Party / org overlay -->
    <SettingsCard v-if="party" title="In-game party / org overlay" anchor="party-overlay" description="MMO-style party list on the right side of the game: names, health and status, with members in the same ship grouped under a ship dial. The order and grouping follow the layout your org (or party owner) sets on voidlog.gg. Click-through; Borderless or Windowed mode only.">
      <template #action>
        <el-switch :model-value="party.partyOverlayEnabled" data-test="party-overlay-switch" aria-label="In-game party / org overlay" @change="(v: boolean) => saveParty({ partyOverlayEnabled: v })" />
      </template>
      <p v-if="displayBlock" class="s-warn">{{ displayBlock }}</p>
      <div class="s-actions">
        <el-button size="small" data-test="overlay-test" :loading="testingOverlay" @click="testOverlay">Show test overlay</el-button>
        <span v-if="overlayTest" class="s-note" :class="overlayTest.ok ? 's-ok' : 's-warn'">{{ overlayTest.text }} {{ overlayTest.ok ? 'If you cannot see it over the game, set the game to Borderless.' : '' }}</span>
        <span v-else class="s-note">Two made-up players for 15 seconds, also without the game.</span>
      </div>
      <p v-if="party.partyOverlayEnabled && live && !live.gameRunning" class="s-warn">Waiting for Star Citizen to start<template v-if="live.gameDetection?.message"> ({{ live.gameDetection.message }})</template></p>
      <p v-if="party.partyOverlayEnabled && partyStatus" :class="partyStatus.status === 'live' ? 's-ok' : 's-warn'">
        {{ partyStatus.status === 'live' ? `Live: ${liveSummary}` : (partyStatus.message || partyStatus.status) }}
      </p>
      <h4 class="s-sublabel">Who is shown</h4>
      <SettingRow label="Show">
        <el-radio-group :model-value="party.partyOverlaySource" size="small" @change="(v: any) => saveParty({ partyOverlaySource: v })">
          <el-radio-button value="org">Org</el-radio-button>
          <el-radio-button value="party">Party</el-radio-button>
        </el-radio-group>
      </SettingRow>
      <div v-if="party.partyOverlaySource === 'org'" class="s-group" data-test="org-list">
        <div class="org-head">
          <span class="s-row__label">Orgs to show</span>
          <div v-if="orgs && orgs.length" class="s-actions">
            <el-button size="small" data-test="orgs-all" @click="setAllOrgs(true)">All</el-button>
            <el-button size="small" data-test="orgs-none" @click="setAllOrgs(false)">None</el-button>
          </div>
        </div>
        <div v-if="orgs === null" class="s-note">Loading your orgs…</div>
        <div v-else-if="orgsError" class="s-warn">Could not load your orgs. <el-button link size="small" @click="loadOrgs">Retry</el-button></div>
        <div v-else-if="!orgs.length" class="s-note" data-test="orgs-empty">No verified org membership yet. Verify your RSI profile on voidlog.gg and your orgs appear here.</div>
        <template v-else>
          <div class="org-list">
            <el-checkbox
              v-for="o in orgs"
              :key="o.tag"
              class="org-check"
              :data-test="`org-${o.tag}`"
              :model-value="!unticked.has(o.tag)"
              @change="(v: any) => setOrg(o.tag, !!v)"
            >
              {{ o.name ? `[${o.tag}] ${o.name}` : `[${o.tag}]` }}<span v-if="o.primary" class="s-muted">&nbsp;· main org</span>
            </el-checkbox>
          </div>
          <p class="s-note">
            Your main org (or the first ticked one, if you untick it) is always shown, with you in it, even when nobody else is online. Another ticked org appears only while at least one of its other members is online, and goes again a little after the last one leaves. You are listed in every org shown; anyone else in several of your orgs is listed once, under the first. Up to {{ MAX_OVERLAY_ORGS }} orgs; orgs you join later are ticked until you untick them.
          </p>
          <SettingRow label="Show orgs with nobody online" :help="party.partyOverlayShowEmptyOrgs ? 'On: every ticked org has a section, also when nobody in it is online.' : 'Off: orgs where nobody else is online stay hidden until someone comes on.'">
            <el-switch :model-value="party.partyOverlayShowEmptyOrgs" data-test="show-empty-orgs" aria-label="Show orgs with nobody online" @change="(v: boolean) => saveParty({ partyOverlayShowEmptyOrgs: v })" />
          </SettingRow>
        </template>
      </div>
      <div v-else class="s-group">
        <div v-if="partyStatus?.party" class="s-inset party-box">
          <div class="party-head">
            <span class="party-name">{{ partyStatus.party.name }} · {{ partyStatus.party.members.length }}/{{ partyStatus.party.max ?? 10 }}</span>
            <div v-if="inGame" class="s-actions">
              <el-button size="small" :loading="partyBusy" data-test="hide-game-party" title="Stop showing this party in VOIDLOG until you join a party in the game again" @click="partyAction('leave')">Hide from VOIDLOG</el-button>
            </div>
            <div v-else class="s-actions">
              <template v-if="isOwner && partyStatus.party.code">
                <el-button size="small" @click="copyCode(partyStatus.party.code)">Copy invite code {{ partyStatus.party.code }}</el-button>
                <el-button size="small" :disabled="partyBusy" title="Make a new code; the old one stops working" @click="rotateCode">New code</el-button>
              </template>
              <span v-else-if="!isOwner" class="s-note">Ask the owner for the invite code</span>
              <el-button size="small" :loading="partyBusy" @click="partyAction('leave')">Leave</el-button>
            </div>
          </div>
          <ul class="party-members">
            <li v-for="m in partyStatus.party.members" :key="m.userId">
              <span class="party-member">
                {{ m.name }}
                <span v-if="!inGame && m.userId === partyStatus.party.ownerId" class="party-tag">Owner</span>
                <span v-if="m.userId === partyStatus.selfId" class="party-tag you">You</span>
              </span>
              <span v-if="isOwner && m.userId !== partyStatus.selfId" class="party-member-actions">
                <el-button size="small" text :disabled="partyBusy" @click="memberAction('transfer', m.userId, m.name)">Make owner</el-button>
                <el-button size="small" text type="danger" :disabled="partyBusy" @click="memberAction('kick', m.userId, m.name)">Remove</el-button>
              </span>
            </li>
          </ul>
          <div class="party-foot">
            <span class="s-note">{{ inGame ? 'Your party in Star Citizen, found from the game: change it in the game. Turn it off under Sharing.' : isOwner ? 'You set the order and which ships are expanded for everyone in the party.' : 'The party owner sets the order.' }}</span>
            <el-button v-if="isOwner" size="small" @click="openPartyPage">Edit order on voidlog.gg</el-button>
          </div>
        </div>
        <p v-if="!partyStatus?.party" class="s-note">Join a party in the game with someone who uses VOIDLOG and it shows here by itself. Or make a VOIDLOG party with an invite code:</p>
        <div v-if="!partyStatus?.party" class="party-join">
          <el-button size="small" :loading="partyBusy" @click="partyAction('create')">Create a party</el-button>
          <div class="s-actions">
            <el-input :model-value="joinCode" class="join-code" data-test="join-code" size="small" placeholder="e.g. K7QX4M" maxlength="8" aria-label="Party invite code" @update:model-value="(v: string) => (joinCode = v.toUpperCase())" />
            <el-button size="small" :loading="partyBusy" :disabled="!joinCode.trim()" @click="partyAction('join')">Join</el-button>
          </div>
        </div>
      </div>
      <h4 class="s-sublabel">Look</h4>
      <SettingRow label="Compact" help="Only for you.">
        <el-switch :model-value="party.partyOverlayCompact" aria-label="Compact" @change="(v: boolean) => saveParty({ partyOverlayCompact: v })" />
      </SettingRow>
      <SettingRow label="Size">
        <el-slider v-model="drafts.scale" :min="0.75" :max="1.5" :step="0.05" aria-label="Size" @change="(v: any) => saveParty({ partyOverlayScale: Number(v) })" />
      </SettingRow>
      <SettingRow label="Distance from top" help="Percent of the screen height.">
        <el-slider v-model="drafts.offsetY" :min="0" :max="60" :step="1" aria-label="Distance from top" @change="(v: any) => saveParty({ partyOverlayOffsetY: Number(v) })" />
      </SettingRow>
      <SettingRow label="Display">
        <el-select :model-value="party.partyOverlayDisplayId" aria-label="Display" @change="(v: number) => saveParty({ partyOverlayDisplayId: v })">
          <el-option :value="0" label="Primary display" />
          <el-option v-for="d in displays" :key="d.id" :value="d.id" :label="`${d.label} (${d.width}×${d.height})${d.primary ? ' · primary' : ''}`" />
        </el-select>
      </SettingRow>
      <h4 class="s-sublabel">Hotkeys</h4>
      <SettingRow label="Party / Org switch hotkey">
        <el-input v-model="drafts.switchHotkey" class="hotkey" data-test="switch-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+Shift+P" @change="(v: string) => saveParty({ partyOverlaySwitchHotkey: v.trim() })" />
      </SettingRow>
      <SettingRow label="Hide/show hotkey" help="While the overlay is enabled.">
        <el-input v-model="drafts.partyHotkey" class="hotkey" data-test="party-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+P" @change="(v: string) => saveParty({ partyOverlayHotkey: v.trim() })" />
      </SettingRow>
    </SettingsCard>

    <!-- Game.log diff -->
    <SettingsCard title="Game.log change tracking" anchor="log-diff" description="Compares the kinds of lines in the current Game.log with the previous one we parsed, and flags parser patterns that stopped matching (useful right after a patch).">
      <template #action>
        <el-switch :model-value="settings.logDiffEnabled" aria-label="Game.log change tracking" @change="(v: boolean) => save({ logDiffEnabled: v })" />
      </template>
      <dl v-if="live?.logDiff" class="s-kv s-mono">
        <dt>Current</dt><dd>{{ live.logDiff.current.build.fileVersion ?? '?' }} ({{ live.logDiff.current.lines }} lines, {{ live.logDiff.current.signatures }} kinds)</dd>
        <dt>Previous</dt><dd><template v-if="live.logDiff.baseline">{{ live.logDiff.baseline.build.fileVersion ?? '?' }} ({{ live.logDiff.baseline.source }})</template><template v-else>none yet</template></dd>
        <template v-if="live.logDiff.baseline"><dt>Changes</dt><dd>+{{ live.logDiff.counts.added }} new · {{ live.logDiff.counts.notSeen }} not seen · {{ live.logDiff.counts.common }} same</dd></template>
        <template v-if="live.logDiff.lostPatterns.length"><dt>Lost</dt><dd class="s-bad">Parser patterns lost: {{ live.logDiff.lostPatterns.map((p: any) => p.name).join(', ') }}</dd></template>
      </dl>
      <div class="s-actions">
        <el-button size="small" @click="exportDiff">Export full report</el-button>
        <el-button size="small" @click="compareFiles(false)">Compare a log with current…</el-button>
        <el-button size="small" @click="compareFiles(true)">Compare two logs…</el-button>
      </div>
    </SettingsCard>
  </div>
</template>

<style scoped>
.tele > * + * { margin-top: 16px; }
.cfg-list { border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 2px; background: #0f0f13; }
.cfg-row { display: grid; grid-template-columns: 96px minmax(0, 1fr) auto auto; min-height: 44px; align-items: center; gap: 12px; padding: 8px 12px; font-size: 13px; }
.cfg-row + .cfg-row { border-top: 1px solid rgba(255, 255, 255, 0.06); }
.cfg-name { font-weight: 600; color: #fff; }
.cfg-name.s-ok { color: #4ade80; }
.cfg-path, .rec-file { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: #a1a1ae; cursor: default; }
.rec-file { display: block; }
.cfg-state { display: inline-flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 600; white-space: nowrap; }
.cfg-state svg { width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
.cfg-row > .cfg-state.s-ok { grid-column: 3 / 5; justify-self: end; }
@container (max-width: 480px) {
  .cfg-row { grid-template-columns: minmax(0, 1fr) auto; }
  .cfg-path { grid-column: 1 / -1; grid-row: 2; }
}
.hotkey { font-family: ui-monospace, 'Cascadia Mono', Consolas, monospace; }
.hotkey :deep(input) { font-family: inherit; font-size: 12.5px; }
.org-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.s-group > * + * { margin-top: 8px; }
.org-list { display: flex; flex-direction: column; align-items: flex-start; }
.org-list .el-checkbox { height: 28px; margin-right: 0; }
.party-box > * + * { margin-top: 10px; }
.party-head, .party-foot, .party-join { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.party-name { color: #fff; font-weight: 600; }
.party-members { margin: 0; padding: 0; list-style: none; }
.party-members li { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 30px; font-size: 13px; }
.party-member { color: #fff; }
.party-member-actions { display: flex; gap: 4px; }
.party-member-actions .el-button + .el-button { margin-left: 0; }
.join-code { width: 130px; }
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
