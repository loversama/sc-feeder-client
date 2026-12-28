<script setup lang="ts">
/** The "3D models" card: the one on/off, what is being built, the space it takes and Delete. */
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import SettingsCard from './SettingsCard.vue';
import SettingRow from './SettingRow.vue';
import { sizeWords, waitStatus, type Local3dState } from '../../../shared/local3d';

const api = window.voidlogLocal3d;
const state = ref<Local3dState | null>(null);
const asking = ref(false);
const keep = ref<{ $el?: HTMLElement } | null>(null);
const del = ref<{ $el?: HTMLElement } | null>(null);
const toggle = ref<{ focus?: () => void } | null>(null);

async function look(): Promise<void> {
  state.value = (await api?.state()) ?? null;
}
let off: (() => void) | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
onMounted(() => {
  off = api?.onState((s) => (state.value = s));
  void look();
  // the free space, the folder and the models' size change without a word
  timer = setInterval(look, 3000);
});
onUnmounted(() => {
  off?.();
  clearInterval(timer);
});

/** Before the yes the switch asks the question and stays off. */
function change(on: boolean | string | number): void {
  if (!state.value?.yes) void api?.ask();
  else void api?.setOn(on === true);
}

/** What the inset says; null: there is none. */
const inset = computed((): { words: string; kind: string; count?: string; percent?: number } | null => {
  const s = state.value;
  if (!s?.yes || !s.on) return null;
  const why = s.why ?? (s.found ? null : 'nogame');
  const count = s.progress && s.progress.done < s.progress.total ? s.progress : null;
  if (why === 'helper' || why === 'nogame') return { words: why === 'nogame' ? "Star Citizen wasn't found on this PC" : "3D can't be built on this PC", kind: why };
  // the count is of gear alone: with it full, stations and Nyx I may still wait
  if (!count && !why) return null;
  const numbers = count ? { count: `${count.done} of ${count.total}`, percent: Math.round((count.done / count.total) * 100) } : {};
  if (why) {
    const status = waitStatus(why, s.free);
    return { words: status.number ? `${status.words}, ${status.number}` : status.words, kind: why === 'paused' ? 'paused' : 'waits', ...numbers };
  }
  return { words: s.current ? `Building ${s.current}` : 'Building', kind: 'building', ...numbers };
});

async function askDelete(): Promise<void> {
  asking.value = true;
  await nextTick();
  keep.value?.$el?.focus();
}
async function keepThem(): Promise<void> {
  if (!asking.value) return;
  asking.value = false;
  await nextTick();
  del.value?.$el?.focus();
}
async function remove(): Promise<void> {
  asking.value = false;
  await api?.remove();
  await look();
  toggle.value?.focus?.();
}
</script>

<template>
  <SettingsCard v-if="state?.offered" title="3D models" description="Built on this PC from your Star Citizen files. After a game update they renew themselves." anchor="local3d">
    <template #action>
      <el-switch ref="toggle" :model-value="state.on" aria-label="3D models" data-test="local3d-on" @change="change" />
    </template>
    <div v-if="inset" class="s-inset l3" :class="inset.kind" data-test="local3d-progress">
      <div class="line">
        <span class="words" role="status">{{ inset.words }}</span>
        <span v-if="inset.count" class="count">{{ inset.count }}</span>
        <el-button v-if="inset.kind === 'building'" size="small" @click="api?.pause(true)">Pause</el-button>
        <el-button v-else-if="inset.kind === 'paused'" size="small" @click="api?.pause(false)">Resume</el-button>
        <el-button v-else-if="inset.kind === 'helper'" size="small" @click="api?.retry()">Try again</el-button>
        <el-button v-else-if="inset.kind === 'nogame'" size="small" @click="api?.chooseFolder()">Choose folder</el-button>
      </div>
      <p v-if="inset.kind === 'helper'" class="why">The builder didn't run. A virus scanner may be blocking it.</p>
      <div v-if="inset.percent !== undefined" class="bar" role="progressbar" aria-label="Built" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="inset.percent" :aria-valuetext="inset.count"><i :style="{ width: `${inset.percent}%` }" /></div>
    </div>
    <!-- a second question in the same place, no window -->
    <SettingRow v-if="asking" label="Delete all 3D models?" help="Everything goes back to 2D. You can build them again." @keydown.esc.stop.prevent="keepThem">
      <el-button type="danger" plain data-test="local3d-delete-yes" @click="remove">Delete</el-button>
      <el-button ref="keep" @click="keepThem">Keep</el-button>
    </SettingRow>
    <SettingRow v-else-if="state.space >= 5e5 && state.yes" label="Space used" :help="sizeWords(state.space)">
      <el-button ref="del" data-test="local3d-delete" @click="askDelete">Delete</el-button>
    </SettingRow>
  </SettingsCard>
</template>

<style scoped>
.l3 { padding: 10px 12px; }
.line { display: flex; align-items: center; gap: 12px; }
.words { flex: 1; min-width: 0; color: var(--th-strong, #fff); }
.count { flex: none; color: var(--th-dim, #a1a1aa); font-variant-numeric: tabular-nums; }
.helper .words { color: #fbbf24; }
.why { margin: 4px 0 0; color: var(--th-dim, #a1a1aa); font-size: 12.5px; }
.bar { height: 4px; margin-top: 10px; background: rgba(255, 255, 255, 0.11); }
.bar i { display: block; height: 100%; background: var(--th-acc, #8484fc); transition: width 0.3s; }
.waits .bar i, .paused .bar i { background: #858594; }
@media (prefers-reduced-motion: reduce) { .bar i { transition: none; } }
</style>
