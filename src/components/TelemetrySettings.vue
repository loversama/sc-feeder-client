<script setup lang="ts">
/** Settings → Telemetry & Overlay: game telemetry, sharing, in-game overlay, Game.log diff. */
import { computed, onMounted, onUnmounted, reactive, ref } from 'vue';
import type { OrgChoice } from '../../shared/overlay/org-tag';
import { MAX_OVERLAY_ORGS, toggleOrg } from '../../shared/overlay/overlay-sections';
import { PICK_KEYS, droppedKeyNote } from '../../shared/location/keys';
import { ElMessage } from 'element-plus';
import SettingsCard from './settings/SettingsCard.vue';
import SettingRow from './settings/SettingRow.vue';
import CfgByHand from './CfgByHand.vue';

type Settings = {
  telemetryEnabled: boolean;
  telemetryShare: boolean;
  telemetryShareBalance: boolean;
  overlayEnabled: boolean;
  overlayAlwaysShow: boolean;
  overlayHotkey: string;
  logDiffEnabled: boolean;
  telemetryRecord: boolean;
  figureColours: 'voidlog' | 'real';
  locationFromClipboard: boolean;
  locationFromDisplay: boolean;
  compassOverlay: boolean;
  compassOrg: boolean;
  missionGoals: boolean;
  compassMarkers: boolean;
  compassPlaces: number;
  placeTitle: boolean;
  placeTitleLook: string;
  locationAutoAsk: boolean;
  locationAskGap: number;
  locationAskKey: number;
  locationAskKeyDropped: number;
  routeNextKey: number;
};

type PartySettings = {
  partyOverlayEnabled: boolean;
  partyOverlayPartyEnabled: boolean;
  partyOverlayOrgTag: string;
  partyOverlayOrgsUnticked: string[];
  partyOverlayShowEmptyOrgs: boolean;
  partyOverlayHotkey: string;
  partyOverlayCompact: boolean;
  partyOverlayScale: number;
  partyOverlayOffsetY: number;
  partyOverlayDisplayId: number;
  partyOverlaySwitchHotkey: string;
  partyOverlayEffects: 'on' | 'calm' | 'off';
};
type DisplayRow = { id: number; label: string; width: number; height: number; primary: boolean };
type PartyStatus = {
  status: string;
  message: string | null;
  source: { scope: string; id: string; label: string } | null;
  /** Member ids are opaque (room-scoped). */
  party: { id: string; name: string; source?: 'game' | 'code'; max?: number; ownerId: string; members: { userId: string; name: string }[] } | null;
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
/** The automatic /showlocation: only on Windows, and why it stopped if it did. */
const autoAsk = ref<{ available: boolean; status: string; reason?: string; display?: boolean; last?: { at: number; result: string } | null; since?: number | null; fixAt?: number | null } | null>(null);
const lastTry = computed(() => {
  const l = autoAsk.value?.last;
  return l ? `Last automatic try ${new Date(l.at).toTimeString().slice(0, 5)}: ${l.result}.` : 'No automatic try yet.';
});
const clock = (at: number) => new Date(at).toTimeString().slice(0, 5);
const waitingSince = computed(() => {
  const a = autoAsk.value;
  return [a?.since ? `Since ${clock(a.since)}.` : '', a?.fixAt ? `Last reading ${clock(a.fixAt)}.` : ''].filter(Boolean).join(' ');
});
async function copyHistory() {
  const lines = await api.invoke('location:copy-history').catch(() => 0);
  if (lines) ElMessage.success('Copied');
  else ElMessage.info('Nothing has happened yet');
}
const askKeys = PICK_KEYS;
const cfg = ref<{ path: string; exists: boolean; enabled: boolean; channels: CfgRow[] } | null>(null);
const live = ref<any>(null);
const busy = ref(false);
const party = ref<PartySettings | null>(null);
const partyStatus = ref<PartyStatus>(null);
const partyBusy = ref(false);
const displays = ref<DisplayRow[]>([]);
/** The in-game party is changed in the game; it can only be hidden here. */
const inGame = computed(() => partyStatus.value?.party?.source === 'game');
/** "[VOID] 3 online · [WING] 1 online" (every section), for the status line. */
const liveSummary = computed(() => {
  const st = partyStatus.value;
  const secs = st?.sections?.length ? st.sections : st?.source?.scope === 'org' ? [{ source: st.source, online: st.online }] : [];
  return secs.map((x) => `${x.source.label} ${x.online} online`).join(' · ');
});
const anyOverlay = computed(() => !!party.value && (party.value.partyOverlayEnabled || party.value.partyOverlayPartyEnabled));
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
  // what is in the way of the automatic /showlocation changes while the page is open
  if (autoAsk.value?.available) autoAsk.value = await api.invoke('location:auto').catch(() => autoAsk.value);
}

async function saveParty(patch: Partial<PartySettings>) {
  party.value = await api.invoke('party-overlay:set-settings', patch);
  syncDrafts();
}

async function leaveParty() {
  const wasInGame = inGame.value;
  partyBusy.value = true;
  try {
    const r = await api.invoke('party-overlay:party', { action: 'leave' });
    if (!r?.ok) ElMessage.error(r?.error ?? 'Party action failed');
    else ElMessage.success(wasInGame ? 'Hidden from VOIDLOG' : 'Left the party');
    partyStatus.value = await api.invoke('party-overlay:status');
  } finally {
    partyBusy.value = false;
  }
}

async function save(patch: Partial<Settings>) {
  settings.value = await api.invoke('telemetry:set-settings', patch);
  syncDrafts();
}

/** The instructions for doing it by hand: because the player asked, or because the file was not written. */
const byHand = ref<{ paths?: string[]; why?: 'read-only' | 'refused' } | null>(null);
async function cfgFound() {
  cfg.value = await api.invoke('telemetry:user-cfg-status');
}

async function enableCfg(channel: string = 'all') {
  busy.value = true;
  try {
    const r = await api.invoke('telemetry:enable-user-cfg', channel);
    if (r?.ok) {
      const done = (r.results ?? []).filter((x: any) => x.changed).map((x: any) => x.channel);
      const refused = (r.results ?? []).filter((x: any) => x.byHand);
      byHand.value = refused.length ? { paths: refused.map((x: any) => x.path), why: refused.some((x: any) => x.why === 'refused') ? 'refused' : 'read-only' } : null;
      if (done.length) ElMessage.success(`Enabled in ${done.join(', ')}. ${live.value?.gameRunning ? 'In the running game, switch on Options > Comms, FOIP, VR & Head Tracking > Game Telemetry.' : 'Now start the game.'}`);
      else if (!refused.length) ElMessage.success('Already enabled in user.cfg');
    }
    else byHand.value = { why: 'refused' };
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
  autoAsk.value = await api.invoke('location:auto').catch(() => null);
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
            <span class="cfg-acts">
              <el-button size="small" type="primary" :disabled="busy" @click="enableCfg(c.channel)">Enable</el-button>
              <el-button size="small" @click="byHand = { paths: [c.path] }">Set it up by hand</el-button>
            </span>
          </template>
        </div>
      </div>
      <div v-if="(cfg?.channels?.length ?? 0) > 1" class="s-actions">
        <el-button size="small" :disabled="cfg?.channels.every((c) => c.enabled) || busy" @click="enableCfg('all')">Enable in all channels</el-button>
      </div>
      <CfgByHand v-if="byHand" :key="`${byHand.why}${byHand.paths}`" class="cfg-by-hand" :paths="byHand.paths" :why="byHand.why" @changed="cfgFound" @close="byHand = null" />
      <div v-else class="s-actions">
        <el-button size="small" @click="byHand = {}">Set it up by hand</el-button>
      </div>
      <p class="s-note">Adds <code>server.game.telemetry.enabled=1</code> to each channel's user.cfg, next to its Game.log (a timestamped .bak copy is kept). A write-protected file is left as it is unless you choose "Add it for me". Channels are detected from your Star Citizen folder (General settings).</p>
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

    <SettingsCard title="Figure colours" anchor="figure-colours">
      <template #action>
        <el-radio-group :model-value="settings.figureColours" size="small" aria-label="Figure colours" @change="(v: any) => save({ figureColours: v })">
          <el-radio-button value="voidlog">Theme</el-radio-button>
          <el-radio-button value="real">Real colours</el-radio-button>
        </el-radio-group>
      </template>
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

    <SettingsCard title="Your position" anchor="position" description="Type /showlocation in the game once. VOIDLOG reads the copied line and follows you from there with telemetry. People who see your location see this exact one.">
      <SettingRow label="Read /showlocation from the clipboard" help="Only while Star Citizen runs. Nothing but the coordinates line is kept.">
        <el-switch :model-value="settings.locationFromClipboard" aria-label="Read /showlocation from the clipboard" @change="(v: boolean) => save({ locationFromClipboard: v })" />
      </SettingRow>
      <template v-if="autoAsk?.available">
        <SettingRow v-if="settings.locationFromClipboard" label="Read the position from the game's display" :help="autoAsk.display ? 'Reading from the game\'s display now: nothing is typed.' : 'While the game shows its position text at the top right (console command r_DisplayInfo 2), VOIDLOG reads it there, on this PC only, and types nothing.'">
          <el-switch :model-value="settings.locationFromDisplay" aria-label="Read the position from the game's display" @change="(v: boolean) => save({ locationFromDisplay: v })" />
        </SettingRow>
        <SettingRow label="Type /showlocation for me" help="VOIDLOG types /showlocation in the game's chat for you; RSI's terms don't allow macro programs. Only when it is needed and you are not pressing anything. What you had copied (text or a picture) is put back. Once it knows your chat box it pastes only when it sees it open (a borderless window helps). If no coordinates come back it waits a few minutes, or until your next landing or jump.">
          <el-switch :model-value="settings.locationAutoAsk" aria-label="Type /showlocation for me" @change="(v: boolean) => save({ locationAutoAsk: v })" />
        </SettingRow>
        <SettingRow :label="`At most every ${settings.locationAskGap} s`" help="It asks only when the position has become too loose.">
          <el-slider :model-value="settings.locationAskGap" :min="10" :max="30" :step="5" show-stops aria-label="Smallest time between two, seconds" style="width: 180px" @change="(v: number) => save({ locationAskGap: v })" />
        </SettingRow>
        <SettingRow label="Key to do it once" help="Works in the game, also with the switch off.">
          <el-select :model-value="settings.locationAskKey" aria-label="Key to do it once" style="width: 140px" @change="(v: number) => save({ locationAskKey: v })">
            <el-option v-for="[vk, name] in askKeys" :key="vk" :label="name" :value="vk" />
          </el-select>
        </SettingRow>
        <p v-if="droppedKeyNote(settings.locationAskKeyDropped)" class="s-warn">{{ droppedKeyNote(settings.locationAskKeyDropped) }}</p>
        <p v-if="autoAsk.status && autoAsk.status !== autoAsk.reason" class="s-warn">{{ autoAsk.status }}</p>
        <SettingRow v-if="settings.locationAutoAsk" label="What it is doing" :help="`${autoAsk.reason ?? ''} ${waitingSince} ${lastTry}`">
          <el-button size="small" @click="copyHistory">Copy what happened</el-button>
        </SettingRow>
        <SettingRow label="Key for the next step" help="With a route from the map: go on by hand when a step cannot be seen.">
          <el-select :model-value="settings.routeNextKey" aria-label="Key for the next step" style="width: 140px" @change="(v: number) => save({ routeNextKey: v })">
            <el-option v-for="[vk, name] in askKeys" :key="vk" :label="name" :value="vk" />
          </el-select>
        </SettingRow>
        <p v-if="settings.routeNextKey && settings.routeNextKey === settings.locationAskKey" class="s-hint">One key for both: it asks for your position, and the route goes on by the answer.</p>
      </template>
      <SettingRow label="Compass" help="At the top of the game, near planets and moons: in ships, and on foot while the game's display is read.">
        <el-switch :model-value="settings.compassOverlay" aria-label="Compass" @change="(v: boolean) => save({ compassOverlay: v })" />
      </SettingRow>
      <SettingRow v-if="settings.compassOverlay" label="Show mission goals on the compass">
        <el-switch :model-value="settings.missionGoals" aria-label="Show mission goals on the compass" @change="(v: boolean) => save({ missionGoals: v })" />
      </SettingRow>
      <SettingRow v-if="settings.compassOverlay" label="Show your map markers on the compass" help="Yours and those shared with you: on a planet or moon those there, in space those left in space.">
        <el-switch :model-value="settings.compassMarkers" aria-label="Show your map markers on the compass" @change="(v: boolean) => save({ compassMarkers: v })" />
      </SettingRow>
      <SettingRow v-if="settings.compassOverlay" label="Places on the compass" help="The nearest ones on your planet or moon, and in space the nearest stations. Out in space planets, moons and jump gates are always there.">
        <el-select :model-value="settings.compassPlaces" aria-label="Places on the compass" style="width: 140px" @change="(v: number) => save({ compassPlaces: v })">
          <el-option v-for="n in [0, 1, 3, 5]" :key="n" :label="n ? String(n) : 'None'" :value="n" />
        </el-select>
      </SettingRow>
      <SettingRow v-if="settings.compassOverlay" label="Show org members on the compass" help="The nearest five in your system who share their position with the org.">
        <el-switch :model-value="settings.compassOrg" aria-label="Show org members on the compass" @change="(v: boolean) => save({ compassOrg: v })" />
      </SettingRow>
      <p class="s-note">Map data: <a href="https://starmap.space" target="_blank" rel="noopener">StarMap (starmap.space)</a> by Graupunkt and contributors.</p>
    </SettingsCard>

    <SettingsCard title="Place names on arrival" anchor="place-names" description="When you arrive somewhere, its name appears on screen for a few seconds. Never in a fight. It needs telemetry, and the game in Borderless or Windowed mode.">
      <SettingRow label="Show place names on arrival">
        <el-switch :model-value="settings.placeTitle" data-test="place-title-switch" aria-label="Show place names on arrival" @change="(v: boolean) => save({ placeTitle: v })" />
      </SettingRow>
      <SettingRow v-if="settings.placeTitle" label="Style">
        <el-select :model-value="settings.placeTitleLook || 'movie'" aria-label="Style of the place names" style="width: 300px" @change="(v: string) => save({ placeTitleLook: v })">
          <el-option label="Movie, white, bottom left" value="movie" />
          <el-option label="Big title, out of the depth after a jump" value="title" />
          <el-option label="Big title only" value="title-only" />
          <el-option label="Film caption, bottom right" value="caption" />
        </el-select>
      </SettingRow>
      <div v-if="settings.placeTitle" class="s-actions">
        <el-button size="small" data-test="place-title-test" @click="api.invoke('place-title:test')">Show it</el-button>
      </div>
      <p class="s-note">Some game place names from <a href="https://github.com/GrakePch/star-big-title" target="_blank" rel="noopener">star-big-title</a> by GrakePCH (MIT).</p>
    </SettingsCard>

    <!-- Party / org overlay -->
    <SettingsCard v-if="party" title="In-game party and org overlay" anchor="party-overlay" description="Lists on the right side of the game: names, health and status, with members in the same ship grouped under a ship dial. With both on, your party is on top and your orgs below. Click-through; Borderless or Windowed mode only.">
      <p v-if="displayBlock" class="s-warn">{{ displayBlock }}</p>
      <SettingRow label="Party overlay" help="Appears by itself while you are in a party and goes when you leave.">
        <el-switch :model-value="party.partyOverlayPartyEnabled" data-test="party-overlay-switch" aria-label="Party overlay" @change="(v: boolean) => saveParty({ partyOverlayPartyEnabled: v })" />
      </SettingRow>
      <SettingRow label="Org overlay" help="Your orgs, shown while you play.">
        <el-switch :model-value="party.partyOverlayEnabled" data-test="org-overlay-switch" aria-label="Org overlay" @change="(v: boolean) => saveParty({ partyOverlayEnabled: v })" />
      </SettingRow>
      <SettingRow label="Compass" help="At the top of the game, on its own switch.">
        <el-switch :model-value="settings.compassOverlay" data-test="compass-overlay-switch" aria-label="Compass in the game" @change="(v: boolean) => save({ compassOverlay: v })" />
      </SettingRow>
      <div class="s-actions">
        <el-button size="small" data-test="overlay-test" :loading="testingOverlay" @click="testOverlay">Show test overlay</el-button>
        <span v-if="overlayTest" class="s-note" :class="overlayTest.ok ? 's-ok' : 's-warn'">{{ overlayTest.text }} {{ overlayTest.ok ? 'If you cannot see it over the game, set the game to Borderless.' : '' }}</span>
        <span v-else class="s-note">Two made-up players for 15 seconds, also without the game.</span>
      </div>
      <p v-if="anyOverlay && live && !live.gameRunning" class="s-warn">Waiting for Star Citizen to start<template v-if="live.gameDetection?.message"> ({{ live.gameDetection.message }})</template></p>
      <p v-if="party.partyOverlayEnabled && partyStatus" :class="partyStatus.status === 'live' ? 's-ok' : 's-warn'">
        {{ partyStatus.status === 'live' ? `Live: ${liveSummary}` : (partyStatus.message || partyStatus.status) }}
      </p>
      <div v-if="party.partyOverlayEnabled" class="s-group" data-test="org-list">
        <h4 class="s-sublabel">Orgs</h4>
        <div class="org-head">
          <span class="s-row__label">Orgs to show</span>
          <div v-if="orgs && orgs.length" class="s-actions">
            <el-button size="small" data-test="orgs-all" @click="setAllOrgs(true)">All</el-button>
            <el-button size="small" data-test="orgs-none" @click="setAllOrgs(false)">None</el-button>
          </div>
        </div>
        <div v-if="orgs === null" class="s-note">Loading your orgs…</div>
        <div v-else-if="orgsError" class="s-warn">Could not load your orgs. <el-button link size="small" @click="loadOrgs">Retry</el-button></div>
        <div v-else-if="!orgs.length" class="s-note" data-test="orgs-empty">No verified org membership yet. Org features need a verified RSI name: verify once on voidlog.gg.</div>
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
      <div v-if="party.partyOverlayPartyEnabled" class="s-group" data-test="party-group">
        <h4 class="s-sublabel">Party</h4>
        <div v-if="partyStatus?.party" class="s-inset party-box">
          <div class="party-head">
            <span class="party-name">{{ partyStatus.party.name }} · {{ partyStatus.party.members.length }}/{{ partyStatus.party.max ?? 10 }}</span>
            <el-button size="small" :loading="partyBusy" data-test="hide-game-party" @click="leaveParty">{{ inGame ? 'Hide from VOIDLOG' : 'Leave' }}</el-button>
          </div>
          <ul class="party-members">
            <li v-for="m in partyStatus.party.members" :key="m.userId">
              <span class="party-member">
                {{ m.name }}
                <span v-if="m.userId === partyStatus.selfId" class="party-tag you">You</span>
              </span>
            </li>
          </ul>
        </div>
        <p v-else class="s-note" data-test="party-empty">A party you join in the game shows here, with those in it who use VOIDLOG.</p>
      </div>
      <h4 class="s-sublabel">Look</h4>
      <SettingRow label="Compact" help="Only for you.">
        <el-switch :model-value="party.partyOverlayCompact" aria-label="Compact" @change="(v: boolean) => saveParty({ partyOverlayCompact: v })" />
      </SettingRow>
      <SettingRow label="Effects" help="Both overlays: blinking and shaking on hits, NAV and jumps. Calm: colour changes and the jump only.">
        <el-radio-group :model-value="party.partyOverlayEffects" size="small" data-test="overlay-effects" @change="(v: any) => saveParty({ partyOverlayEffects: v })">
          <el-radio-button value="on">On</el-radio-button>
          <el-radio-button value="calm">Calm</el-radio-button>
          <el-radio-button value="off">Off</el-radio-button>
        </el-radio-group>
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
      <SettingRow label="Org overlay on/off hotkey">
        <el-input v-model="drafts.switchHotkey" class="hotkey" data-test="switch-hotkey" @keyup.enter="blurTarget" placeholder="CommandOrControl+Alt+Shift+P" @change="(v: string) => saveParty({ partyOverlaySwitchHotkey: v.trim() })" />
      </SettingRow>
      <SettingRow label="Hide/show hotkey" help="Hides or shows both.">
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
.cfg-list { border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); }
.cfg-row { display: grid; grid-template-columns: 96px minmax(0, 1fr) auto auto; min-height: 44px; align-items: center; gap: 12px; padding: 8px 12px; font-size: 13px; }
.cfg-row + .cfg-row { border-top: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); }
.cfg-name { font-weight: 600; color: var(--th-strong, #fff); }
.cfg-name.s-ok { color: #4ade80; }
.cfg-path, .rec-file { min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; color: var(--th-dim, #a1a1ae); cursor: default; }
.rec-file { display: block; }
.cfg-acts { display: inline-flex; gap: 8px; white-space: nowrap; }
.cfg-acts :deep(.el-button + .el-button) { margin-left: 0; }
.cfg-by-hand { margin-top: 10px; }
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
.party-head { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 12px; }
.party-name { color: var(--th-strong, #fff); font-weight: 600; }
.party-members { margin: 0; padding: 0; list-style: none; }
.party-members li { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 30px; font-size: 13px; }
.party-member { color: var(--th-strong, #fff); }
.party-tag {
  margin-left: 6px;
  padding: 0 4px;
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.14em;
  text-transform: uppercase;
  color: var(--th-dim, #a1a1ae);
  border: 1px solid var(--th-line, rgba(255, 255, 255, 0.15));
}
.party-tag.you {
  color: var(--th-on-acc, #0b0b0e);
  background: var(--th-acc, rgb(132, 132, 252));
  border-color: var(--th-acc, rgb(132, 132, 252));
}
</style>
