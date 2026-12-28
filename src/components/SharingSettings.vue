<script setup lang="ts">
/** Settings > Sharing: everything the player shares, in one grid. Who down the side, what across the top. */
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';

/** A column to point out (e.g. 'location' when the map question sent the player here). */
const props = defineProps<{ highlight?: string }>();
import { ElMessage } from 'element-plus';
import SettingsCard from './settings/SettingsCard.vue';
import { camTick, isShared, shareColumns, type CamChoice, tickPatch, type ShareKind as Kind, type ShareSide as Side } from '../../shared/sharing-grid';

type Sharing = Record<Exclude<Kind, 'gear'>, Side> & { gear?: Side; gameParty?: boolean; availableOrgs: string[]; telemetry: Side & { all: boolean; everyOrg?: boolean }; bodycam: { enabled: boolean; orgs: string[]; allowLive: boolean; party?: boolean } };

const REASONS: Record<string, string> = {
  'signed-out': 'Sign in to choose what you share.',
  unsupported: 'The server does not support this page yet. Live telemetry and body-cam are under Telemetry & Overlay.',
  failed: 'Your sharing settings could not be loaded.',
};
const PARTY = '\u0000party';
/** What goes to the main process: a copy. A list read from a ref is Vue's proxy, and that cannot be sent. */
const plain = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
/** The player is told that nothing changed; the reason goes to the log. */
function notSaved(err: unknown) {
  console.error('[sharing] not saved:', err instanceof Error ? err.message : err);
  ElMessage.error('Not saved. Your sharing is unchanged.');
}

const api = (window as any).logMonitorApi;
const sharing = ref<Sharing | null>(null);
/** null until this PC's body-cam choices are read: its boxes are not drawn empty meanwhile. */
const cam = ref<CamChoice>(null);
const sendsTelemetry = ref(true);
/** A body cam switch-off the server has not confirmed yet (bodycam-manager). */
const camPending = ref(false);
const problem = ref('');
const columns = computed(() => shareColumns(sharing.value));
const busy = ref(false);

async function load() {
  const [r, camInfo, tele] = await Promise.all([api.getSharing(), api.invoke('bodycam:get').catch(() => null), api.invoke('telemetry:get-settings').catch(() => null)]);
  camPending.value = camInfo?.offNotConfirmed === true;
  // a failed re-read keeps what was read before
  if (camInfo?.settings) cam.value = { enabled: !!camInfo.settings.enabled, orgs: camInfo.settings.orgs ?? [], party: camInfo.settings.party };
  sendsTelemetry.value = tele?.telemetryShare !== false && tele?.telemetryEnabled !== false;
  if (r.ok && r.sharing?.telemetry) { sharing.value = r.sharing; problem.value = ''; } else problem.value = r.ok ? REASONS.unsupported : REASONS[r.reason] ?? REASONS.failed;
}
onMounted(load);
// The line about party sharing was seen or answered in the main window: the boxes changed on the server.
let stopListening: unknown;
onMounted(() => (stopListening = api.onIpcMessage?.('sharing:changed', () => void load())));
onUnmounted(() => typeof stopListening === 'function' && stopListening());
let stopCam: unknown;
onMounted(() => (stopCam = api.onIpcMessage?.('bodycam:settings-changed', () => void load())));
onUnmounted(() => typeof stopCam === 'function' && stopCam());
// Bring the highlighted column into view once the grid is there.
watch([() => props.highlight, sharing], async ([h]) => {
  if (!h) return;
  await nextTick();
  document.querySelector(`th[data-col="${h}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
});

// the party first: it is the one every player has
const rows = computed(() => [{ id: PARTY, label: 'My party' }, ...(sharing.value?.availableOrgs ?? []).map((tag) => ({ id: tag, label: tag }))]);
const unavailable = (kind: Kind | 'bodycam', who: string) => kind === 'bodycam' && (!cam.value || !sharing.value?.bodycam.enabled || (who === PARTY && sharing.value.bodycam.party === undefined));
const isOn = (kind: Kind | 'bodycam', who: string): boolean => {
  if (!sharing.value) return false;
  if (kind === 'bodycam') return camTick(cam.value, who === PARTY ? { party: true } : { org: who }) === true;
  return isShared(sharing.value, kind, who === PARTY ? { party: true } : { org: who });
};

async function toggle(kind: Kind | 'bodycam', who: string, on: boolean) {
  if (!sharing.value || busy.value) return;
  busy.value = true;
  try {
    const flip = (list: string[]) => (on ? [...list.filter((t) => t !== who), who] : list.filter((t) => t !== who));
    if (kind === 'bodycam') {
      if (!cam.value) return;
      // Sharing that is switched off stays off for everyone this click does not name.
      const current = cam.value.enabled ? cam.value.orgs : [];
      const orgs = who === PARTY ? current : flip(current);
      const party = who === PARTY ? on : cam.value.enabled && cam.value.party === true;
      const partyPatch = who === PARTY || cam.value.party ? { party, ...(party ? {} : { partyLive: false }) } : {};
      const r = await api.invoke('bodycam:set-settings', plain({ orgs, enabled: orgs.length > 0 || party, ...partyPatch }));
      cam.value = { enabled: r.settings.enabled, orgs: r.settings.orgs, party: r.settings.party };
    } else {
      const r = await api.setSharing(plain(tickPatch(sharing.value, kind, who === PARTY ? { party: true } : { org: who }, on)));
      if (!r.ok) throw new Error(r.reason);
      sharing.value = r.sharing;
    }
  } catch (err) {
    notSaved(err);
  } finally {
    busy.value = false;
  }
}

/** "Use my in-game party": off takes you out of it at once. Not shown by a server from before the in-game party. */
async function setGameParty(on: boolean) {
  if (!sharing.value || busy.value) return;
  busy.value = true;
  try {
    const r = await api.setSharing({ gameParty: on });
    if (!r.ok) throw new Error(r.reason);
    sharing.value = r.sharing;
  } catch (err) {
    notSaved(err);
  } finally {
    busy.value = false;
  }
}

const sharesAnything = computed(() => rows.value.some((r) => columns.value.some((c) => isOn(c.id, r.id))));
async function stopAll() {
  busy.value = true;
  try {
    const r = await api.stopSharing();
    const c = await api.invoke('bodycam:set-settings', { orgs: [], enabled: false, ...(cam.value && cam.value.party === undefined ? {} : { party: false, partyLive: false }) });
    if (!r.ok) throw new Error(r.reason);
    sharing.value = r.sharing;
    cam.value = { enabled: c.settings.enabled, orgs: c.settings.orgs, party: c.settings.party };
    // no "done" while the body cam's part is still on its way
    if (!c.offPending) ElMessage.success('You no longer share anything.');
  } catch (err) {
    console.error('[sharing] not stopped completely:', err instanceof Error ? err.message : err);
    ElMessage.error('Sharing could not be stopped completely. Check the grid and try again.');
    await load();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SettingsCard title="What you share, and with whom" anchor="sharing" description="Tick what an org or your party may see. Leaving an org ends sharing with it.">
    <p v-if="!sharing && !problem" class="note">Loading…</p>
    <p v-else-if="problem" class="problem">{{ problem }} <button type="button" class="s-link" @click="load">Try again</button></p>
    <template v-else-if="sharing">
      <p v-if="!cam" class="s-warn" data-test="bodycam-unread">Body cam settings could not be loaded. <button type="button" class="s-link" @click="load">Try again</button></p>
      <p v-if="camPending" class="s-warn" role="status" data-test="bodycam-off-pending">Body cam: not switched off yet, trying again.</p>
      <div class="scroll">
        <table>
          <thead>
            <tr><th scope="col" class="who">Shared with</th><th v-for="c in columns" :key="c.id" scope="col" :class="{ hl: props.highlight === c.id }" :data-col="c.id"><span class="name">{{ c.label }}</span><span v-if="c.hint" class="hint">{{ c.hint }}</span></th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id" :class="{ party: r.id === PARTY }">
              <th scope="row" class="who" :title="r.label">{{ r.label }}</th>
              <td v-for="c in columns" :key="c.id" :class="{ hl: props.highlight === c.id }" :data-cell="c.id" :title="unavailable(c.id, r.id) ? (c.id === 'bodycam' && !cam ? 'Not loaded' : 'Not available') : undefined">
                <span v-if="unavailable(c.id, r.id)" class="none">–</span>
                <el-checkbox v-else :model-value="isOn(c.id, r.id)" :disabled="busy" :aria-label="`Share ${c.label} with ${r.label}`" @change="(on: any) => toggle(c.id, r.id, !!on)" />
              </td>
            </tr>
          </tbody>
        </table>
        <ul class="legend">
          <li v-for="c in columns.filter((c) => c.hint)" :key="c.id"><b>{{ c.label }}</b> {{ c.hint }}</li>
        </ul>
      </div>
      <p v-if="!sendsTelemetry" class="note">Live telemetry is turned off under Telemetry & Overlay, so nobody receives it from this PC whatever is ticked here.</p>
      <p class="note">{{ sharing.telemetry.all || sharing.telemetry.everyOrg ? 'Live telemetry includes orgs you join later.' : 'Orgs you join later get nothing until you tick them.' }}</p>
      <div v-if="typeof sharing.gameParty === 'boolean'" class="game-party" data-test="game-party">
        <el-switch :model-value="sharing.gameParty" :disabled="busy" aria-label="Use my in-game party" @change="(on: any) => setGameParty(!!on)" />
        <div>
          <p class="gp-title">Use my in-game party</p>
          <p class="note">Your party sees what you share with My party.</p>
        </div>
      </div>
      <p v-if="!sharing.availableOrgs.length" class="note">To share with an org, verify your RSI name once on voidlog.gg and be a member of the org.</p>
      <div class="s-actions">
        <el-button type="danger" size="small" :disabled="busy || !sharesAnything" @click="stopAll">Stop sharing everything</el-button>
      </div>
    </template>
  </SettingsCard>
</template>

<style scoped>
.problem { color: var(--th-text, #d4d4d8); }
/* The grid in the map's look: uppercase column labels, plain rows that rise under the pointer.
   It never scrolls sideways: the columns share the width, and a long name is cut with "…" (whole on hover). */
.scroll { container-type: inline-size; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); }
table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 13.5px; }
th, td { padding: 10px 4px; text-align: center; vertical-align: top; }
td, tbody th { vertical-align: middle; }
/* the whole cell is the box's label: a click anywhere in it ticks it */
tbody td { padding: 0; }
tbody td .el-checkbox { display: flex; justify-content: center; width: 100%; height: 52px; margin: 0; }
tbody td .el-checkbox:hover { background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 18%, transparent); }
tbody td .el-checkbox:has(:focus-visible) { box-shadow: inset 0 0 0 2px var(--th-acc, rgb(132, 132, 252)); }
tr.party > * { border-bottom: 3px solid var(--th-line, rgba(255, 255, 255, 0.16)); }
thead th { padding-top: 12px; padding-bottom: 12px; border-bottom: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); background: var(--th-panel, #131317); }
thead .name { font-size: 10.5px; font-weight: 700; line-height: 1.3; letter-spacing: 0.08em; text-transform: uppercase; color: var(--th-dim, #a1a1ae); }
thead th.who { width: 116px; font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--th-faint, #6c6c7a); }
.who { text-align: left; padding-left: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--th-text, #ececf1); font-weight: 500; border-right: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.name { display: block; }
.hint { display: block; color: var(--th-faint, #8b8b96); font-size: 11.5px; font-weight: 400; line-height: 1.35; margin-top: 4px; }
tbody tr + tr { border-top: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); }
tbody tr:hover td, tbody tr:hover th { background: var(--th-raise, #1b1b21); }
.none { display: block; line-height: 52px; color: #55555f; font-size: 12px; }
.legend { display: none; }
/* Narrow (the window as it first opens, and the smallest): short headings, the explanations as lines underneath. */
@container (max-width: 719px) {
  th, td { padding-left: 0; padding-right: 0; }
  thead th { vertical-align: bottom; padding-top: 10px; padding-bottom: 8px; }
  thead .name { font-size: 10px; font-weight: 600; letter-spacing: 0; text-transform: none; }
  thead th.who { width: 74px; padding-left: 8px; white-space: normal; letter-spacing: 0; }
  tbody th.who { padding-left: 8px; font-size: 12.5px; }
  thead th + th { box-shadow: inset 1px 0 0 var(--th-line, rgba(255, 255, 255, 0.08)); }
  thead th + th.hl { box-shadow: inset 0 2px 0 var(--th-acc, rgb(132, 132, 252)); }
  .hint { display: none; }
  .legend { display: block; margin: 0; padding: 8px 10px 10px; list-style: none; border-top: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); color: var(--th-faint, #8b8b96); font-size: 11.5px; line-height: 1.6; }
  .legend b { margin-right: 4px; color: var(--th-dim, #a1a1ae); font-weight: 600; }
}
/* The column another window pointed at (the map's question): an accent edge on top, a light tint below. */
.hl, tbody tr:hover .hl { background: color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 12%, transparent); }
thead th.hl { box-shadow: inset 0 2px 0 var(--th-acc, rgb(132, 132, 252)); }
th.hl .name { color: var(--th-strong, #fff); }
.note { color: var(--th-dim, #a1a1ae); font-size: 12.5px; }
.game-party { display: flex; gap: 12px; align-items: flex-start; margin-top: 12px; padding: 12px 14px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); border-radius: 2px; background: var(--th-panel, #0f0f13); }
.game-party .el-switch { flex: none; margin-top: 1px; }
.gp-title { margin: 0 0 3px; color: var(--th-text, #ececf1); font-size: 13.5px; font-weight: 600; }
.game-party .note { margin: 0; }
</style>
