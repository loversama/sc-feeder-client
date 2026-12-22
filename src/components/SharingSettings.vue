<script setup lang="ts">
/** Settings > Sharing: everything the player shares, in one grid. Who down the side, what across the top. */
import { computed, nextTick, onMounted, ref, watch } from 'vue';

/** A column to point out (e.g. 'location' when the map question sent the player here). */
const props = defineProps<{ highlight?: string }>();
import { ElMessage } from 'element-plus';
import SettingsCard from './settings/SettingsCard.vue';

type Kind = 'telemetry' | 'location' | 'contracts' | 'status' | 'spending';
type Side = { orgs: string[]; party: boolean };
type Sharing = Record<Kind, Side> & { gameParty?: boolean; availableOrgs: string[]; telemetry: Side & { all: boolean }; bodycam: { enabled: boolean; orgs: string[]; allowLive: boolean } };

const COLUMNS: Array<{ id: Kind | 'bodycam'; label: string; hint: string }> = [
  { id: 'telemetry', label: 'Live telemetry', hint: 'Health, ship and flight data while you play' },
  { id: 'bodycam', label: 'Body-cam', hint: 'Pictures of your game window. Not available for parties' },
  { id: 'location', label: 'Location and travel', hint: 'Where you are and your quantum trips, live on the star map. Exact, with distance left, where live telemetry is ticked too' },
  { id: 'contracts', label: 'Contracts', hint: 'Contracts, objectives and rewards' },
  { id: 'status', label: 'Ships and health', hint: 'Ship deliveries, medical beds, rescue calls' },
  { id: 'spending', label: 'Spending', hint: 'What you buy, where and for how much' },
];
const REASONS: Record<string, string> = {
  'signed-out': 'Sign in to choose what you share.',
  unsupported: 'The server does not support this page yet. Live telemetry and body-cam are under Telemetry & Overlay.',
  failed: 'Your sharing settings could not be loaded.',
};
const PARTY = '\u0000party';

const api = (window as any).logMonitorApi;
const sharing = ref<Sharing | null>(null);
const cam = ref<{ enabled: boolean; orgs: string[] }>({ enabled: false, orgs: [] });
const sendsTelemetry = ref(true);
const problem = ref('');
const busy = ref(false);

async function load() {
  const [r, camInfo, tele] = await Promise.all([api.getSharing(), api.invoke('bodycam:get').catch(() => null), api.invoke('telemetry:get-settings').catch(() => null)]);
  cam.value = { enabled: !!camInfo?.settings?.enabled, orgs: camInfo?.settings?.orgs ?? [] };
  sendsTelemetry.value = tele?.telemetryShare !== false && tele?.telemetryEnabled !== false;
  if (r.ok && r.sharing?.telemetry) { sharing.value = r.sharing; problem.value = ''; } else problem.value = r.ok ? REASONS.unsupported : REASONS[r.reason] ?? REASONS.failed;
}
onMounted(load);
// Bring the highlighted column into view once the grid is there.
watch([() => props.highlight, sharing], async ([h]) => {
  if (!h) return;
  await nextTick();
  document.querySelector(`th[data-col="${h}"]`)?.scrollIntoView({ block: 'nearest', inline: 'center' });
});

const rows = computed(() => [...(sharing.value?.availableOrgs ?? []).map((tag) => ({ id: tag, label: tag })), { id: PARTY, label: 'My party' }]);
const isOn = (kind: Kind | 'bodycam', who: string): boolean => {
  if (!sharing.value) return false;
  if (kind === 'bodycam') return cam.value.enabled && cam.value.orgs.includes(who);
  return who === PARTY ? sharing.value[kind].party : sharing.value[kind].orgs.includes(who);
};

async function toggle(kind: Kind | 'bodycam', who: string, on: boolean) {
  if (!sharing.value || busy.value) return;
  busy.value = true;
  try {
    const flip = (list: string[]) => (on ? [...list.filter((t) => t !== who), who] : list.filter((t) => t !== who));
    if (kind === 'bodycam') {
      const orgs = flip(cam.value.enabled ? cam.value.orgs : []);
      const r = await api.invoke('bodycam:set-settings', { orgs, enabled: orgs.length > 0 });
      cam.value = { enabled: r.settings.enabled, orgs: r.settings.orgs };
    } else {
      const { orgs, party } = sharing.value[kind];
      const r = await api.setSharing({ [kind]: who === PARTY ? { orgs, party: on } : { orgs: flip(orgs), party } });
      if (!r.ok) throw new Error(r.reason);
      sharing.value = r.sharing;
    }
  } catch {
    ElMessage.error('Not saved. Your sharing is unchanged.');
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
  } catch {
    ElMessage.error('Not saved. Your sharing is unchanged.');
  } finally {
    busy.value = false;
  }
}

const sharesAnything = computed(() => rows.value.some((r) => COLUMNS.some((c) => isOn(c.id, r.id))));
async function stopAll() {
  busy.value = true;
  try {
    const r = await api.stopSharing();
    const c = await api.invoke('bodycam:set-settings', { orgs: [], enabled: false });
    if (!r.ok) throw new Error(r.reason);
    sharing.value = r.sharing;
    cam.value = { enabled: c.settings.enabled, orgs: c.settings.orgs };
    ElMessage.success('You no longer share anything.');
  } catch {
    ElMessage.error('Sharing could not be stopped completely. Check the grid and try again.');
    await load();
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <SettingsCard title="What you share, and with whom" anchor="sharing" description="Only you and VOIDLOG admins can see these, unless you share them with an org or your party. Sharing starts when you tick a box, not with what happened before. If you leave an org, sharing with it ends, and stays off if you come back.">
    <p v-if="problem" class="problem">{{ problem }} <button type="button" class="s-link" @click="load">Try again</button></p>
    <template v-else-if="sharing">
      <div class="scroll">
        <table>
          <thead>
            <tr><th scope="col" class="who">Shared with</th><th v-for="c in COLUMNS" :key="c.id" scope="col" :class="{ hl: props.highlight === c.id }" :data-col="c.id"><span class="name">{{ c.label }}</span><span class="hint">{{ c.hint }}</span></th></tr>
          </thead>
          <tbody>
            <tr v-for="r in rows" :key="r.id">
              <th scope="row" class="who">{{ r.label }}</th>
              <td v-for="c in COLUMNS" :key="c.id" :class="{ hl: props.highlight === c.id }">
                <span v-if="c.id === 'bodycam' && (r.id === PARTY || !sharing.bodycam.enabled)" class="none" title="Not available">–</span>
                <el-checkbox v-else :model-value="isOn(c.id, r.id)" :disabled="busy" :aria-label="`Share ${c.label} with ${r.label}`" @change="(on: any) => toggle(c.id, r.id, !!on)" />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p v-if="!sendsTelemetry" class="note">Live telemetry is turned off under Telemetry & Overlay, so nobody receives it from this PC whatever is ticked here.</p>
      <p class="note">{{ sharing.telemetry.all ? 'Live telemetry is shared with all your orgs, including ones you join later.' : 'Orgs you join later get nothing until you tick them.' }} Your location and quantum trips only go where you tick Location and travel. Only verified members of an org see what you share with it. “My party” means anyone in the party you are in, and anyone with the invite code can join it{{ typeof sharing.gameParty === 'boolean' ? ', or the party you are in inside the game when that is on below' : '' }}.</p>
      <div v-if="typeof sharing.gameParty === 'boolean'" class="game-party" data-test="game-party">
        <el-switch :model-value="sharing.gameParty" :disabled="busy" aria-label="Use my in-game party" @change="(on: any) => setGameParty(!!on)" />
        <div>
          <p class="gp-title">Use my in-game party</p>
          <p class="note">When you are in a party in Star Citizen with someone who uses VOIDLOG, it becomes your party here by itself: nothing to join. The party sees your short status (on foot, in a ship, downed); your location only if you tick Location and travel for My party above, and everything else only where you tick it. Off takes you out of it at once.</p>
        </div>
      </div>
      <p v-if="!sharing.availableOrgs.length" class="note">To share with an org, verify your RSI handle on voidlog.gg and be a member of the org.</p>
      <div class="s-actions">
        <el-button type="danger" size="small" :disabled="busy || !sharesAnything" @click="stopAll">Stop sharing everything</el-button>
      </div>
    </template>
  </SettingsCard>
</template>

<style scoped>
.problem { color: #d4d4d8; }
/* The grid in the map's look: uppercase column labels, plain rows that rise under the pointer.
   It scrolls sideways in a narrow window; the "Shared with" column stays put. */
.scroll { overflow-x: auto; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 2px; background: #0f0f13; }
table { width: 100%; min-width: 640px; border-collapse: collapse; font-size: 13.5px; }
th, td { padding: 10px 8px; text-align: center; vertical-align: top; }
td, tbody th { vertical-align: middle; }
thead th { width: 14%; padding-top: 12px; padding-bottom: 12px; border-bottom: 1px solid rgba(255, 255, 255, 0.1); background: #131317; }
thead .name { font-size: 10.5px; font-weight: 700; line-height: 1.3; letter-spacing: 0.14em; text-transform: uppercase; color: #a1a1ae; }
thead th.who { font-size: 10.5px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #6c6c7a; }
.who { position: sticky; left: 0; z-index: 1; text-align: left; padding-left: 14px; white-space: nowrap; color: #ececf1; font-weight: 500; background: #0f0f13; box-shadow: 1px 0 0 rgba(255, 255, 255, 0.1); }
thead .who { background: #131317; }
.name { display: block; }
.hint { display: block; color: #8b8b96; font-size: 11.5px; font-weight: 400; line-height: 1.35; margin-top: 4px; }
tbody tr + tr { border-top: 1px solid rgba(255, 255, 255, 0.06); }
tbody tr:hover td, tbody tr:hover th { background: #1b1b21; }
.none { color: #6c6c7a; }
/* The column another window pointed at (the map's question): an accent edge on top, a light tint below. */
.hl, tbody tr:hover .hl { background: rgba(99, 99, 247, 0.12); }
thead th.hl { box-shadow: inset 0 2px 0 rgb(132, 132, 252); }
th.hl .name { color: #fff; }
.note { color: #a1a1ae; font-size: 12.5px; }
.game-party { display: flex; gap: 12px; align-items: flex-start; margin-top: 12px; padding: 12px 14px; border: 1px solid rgba(255, 255, 255, 0.1); border-radius: 2px; background: #0f0f13; }
.game-party .el-switch { flex: none; margin-top: 1px; }
.gp-title { margin: 0 0 3px; color: #ececf1; font-size: 13.5px; font-weight: 600; }
.game-party .note { margin: 0; }
</style>
