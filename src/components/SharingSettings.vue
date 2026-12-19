<script setup lang="ts">
/** Settings: what the player shares of their own Game.log activity, with which org or party. Off by default. */
import { onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';

type Kind = 'location' | 'contracts' | 'status' | 'spending';
type Side = { orgs: string[]; party: boolean };
type Sharing = Record<Kind, Side> & { availableOrgs: string[] };

const KINDS: Array<{ id: Kind; label: string; hint: string }> = [
  { id: 'location', label: 'Location', hint: 'Zones you enter and quantum trips' },
  { id: 'contracts', label: 'Contracts', hint: 'Contracts, objectives and rewards' },
  { id: 'status', label: 'Ships and health', hint: 'Ship deliveries, medical beds, rescue calls' },
  { id: 'spending', label: 'Spending', hint: 'What you buy, where and for how much' },
];
const REASONS: Record<string, string> = {
  'signed-out': 'Sign in to choose what you share.',
  unsupported: 'The server does not support sharing yet.',
  failed: 'Your sharing settings could not be loaded.',
};

const sharing = ref<Sharing | null>(null);
const problem = ref('');
const busy = ref(false);

async function load() {
  const r = await window.logMonitorApi.getSharing();
  if (r.ok) { sharing.value = r.sharing; problem.value = ''; } else problem.value = REASONS[r.reason] ?? REASONS.failed;
}
onMounted(load);

async function save(kind: Kind, side: Partial<Side>) {
  if (!sharing.value) return;
  busy.value = true;
  const r = await window.logMonitorApi.setSharing({ [kind]: { ...sharing.value[kind], ...side } });
  if (r.ok) sharing.value = r.sharing;
  else ElMessage.error('Not saved. Your sharing is unchanged.');
  busy.value = false;
}
const toggleOrg = (kind: Kind, tag: string, on: boolean) => {
  const now = sharing.value?.[kind].orgs ?? [];
  return save(kind, { orgs: on ? [...now, tag] : now.filter((t) => t !== tag) });
};
</script>

<template>
  <div class="bg-theme-bg-panel/80 rounded-lg p-6 border border-theme-border">
    <h4 class="text-lg font-semibold text-theme-text-white">Share your activity</h4>
    <p class="text-gray-400 text-sm mt-1">Everything is private until you tick it. Only what happens from then on is shared, and you can stop at any time.</p>
    <p v-if="problem" class="text-sm mt-4 text-gray-300">{{ problem }} <button class="underline" @click="load">Try again</button></p>
    <table v-else-if="sharing" class="mt-4 w-full text-sm">
      <thead>
        <tr class="text-gray-400 text-left">
          <th class="font-medium pb-2">Who can see it</th>
          <th v-for="tag in sharing.availableOrgs" :key="tag" class="font-medium pb-2 px-2 text-center" scope="col">{{ tag }}</th>
          <th class="font-medium pb-2 px-2 text-center" scope="col">My party</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="k in KINDS" :key="k.id" class="border-t border-theme-border/60">
          <th scope="row" class="py-3 text-left font-normal">
            <span class="text-theme-text-white">{{ k.label }}</span><br><span class="text-gray-400 text-xs">{{ k.hint }}</span>
          </th>
          <td v-for="tag in sharing.availableOrgs" :key="tag" class="text-center px-2">
            <el-checkbox :model-value="sharing[k.id].orgs.includes(tag)" :disabled="busy" :aria-label="`Share ${k.label} with ${tag}`" @change="(on: any) => toggleOrg(k.id, tag, !!on)" />
          </td>
          <td class="text-center px-2">
            <el-checkbox :model-value="sharing[k.id].party" :disabled="busy" :aria-label="`Share ${k.label} with my party`" @change="(on: any) => save(k.id, { party: !!on })" />
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="sharing && !sharing.availableOrgs.length" class="text-gray-400 text-xs mt-3">To share with an org, verify your RSI handle on voidlog.gg and be a member of the org.</p>
  </div>
</template>
