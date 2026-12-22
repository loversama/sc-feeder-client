<script setup lang="ts">
/** One person aboard in full, over the page; Back returns to the same page. Live where their cam allows it. */
import { computed, onBeforeUnmount, watch } from 'vue';
import CamShot from './CamShot.vue';
import CrewVitals from './CrewVitals.vue';
import { useCrewMates } from '../crew-mates';
import { useTelemetry } from '../useTelemetry';
import { agoText } from '../../../shared/telemetry/live-model';

const { opened, openPerson, camLive, looking, now, watchCrew, watchCams, watchCamLive } = useTelemetry();
onBeforeUnmount(watchCrew());
onBeforeUnmount(watchCams());
const mates = useCrewMates();
const m = computed(() => mates.value.find((x) => x.id === opened.value) ?? null);
const live = computed(() => (camLive.value?.status === 'live' && camLive.value.userId === m.value?.id ? camLive.value.image : null));

// watched only while this view is open
watch(() => (m.value?.canLive ? m.value.id : null), (id) => watchCamLive(id), { immediate: true });
onBeforeUnmount(() => watchCamLive(null));
// they left the ship: back to the page
watch(m, (now, before) => before && !now && (opened.value = null));

const full = () => m.value?.person && openPerson(m.value.person);
</script>

<template>
  <section v-if="m" class="co" :class="{ self: m.self }" data-test="crew-open">
    <header>
      <button type="button" class="back" data-test="crew-back" @click="opened = null"><svg class="tl-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>Back</button>
      <b>{{ m.name }}</b><span>{{ m.seat }}</span>
      <i v-if="live">Live</i><i v-else-if="m.age">{{ m.age }}</i>
    </header>
    <CamShot v-if="!m.self" class="big" :image="live ?? m.image" />
    <aside>
      <div class="vit"><CrewVitals :row="m.row" :running="looking" /></div>
      <dl>
        <template v-if="m.row.role"><dt>Role</dt><dd>{{ m.row.role }}</dd></template>
        <template v-if="m.seat"><dt>Seat</dt><dd>{{ m.seat }}</dd></template>
        <template v-if="m.row.bodyTemp"><dt>Body temp</dt><dd>{{ m.row.bodyTemp.toFixed(1) }} °C</dd></template>
      </dl>
      <div v-if="m.events.length" class="last">
        <span class="tl-k">Last events</span>
        <p v-for="(e, i) in m.events" :key="i"><time>{{ agoText(now, e.at) }}</time>{{ e.text }}</p>
      </div>
      <button v-if="m.person" type="button" class="full" @click="full">Open full telemetry</button>
    </aside>
  </section>
</template>

<style scoped>
.co { flex: 1; min-width: 0; min-height: 0; height: 100%; display: grid; grid-template: auto minmax(0, 1fr) / minmax(0, 1fr) 300px; gap: 8px; }
header { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; min-width: 0; height: 46px; padding-right: 14px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
.back { align-self: stretch; display: flex; align-items: center; gap: 8px; padding: 0 16px; font-weight: 700; background: var(--tl-acc); color: var(--tl-on-acc); border: 0; cursor: pointer; }
.back .tl-ic { width: 16px; height: 16px; }
header b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 17px; color: var(--tl-strong); }
header span { white-space: nowrap; color: var(--tl-dim); }
header i { margin-left: auto; white-space: nowrap; font-style: normal; color: var(--tl-dim); }
.big { border: 1px solid var(--tl-line); }
.big :deep(img) { object-fit: contain; }
aside { display: flex; flex-direction: column; gap: 14px; min-height: 0; padding: 14px; background: var(--tl-panel); border: 1px solid var(--tl-line); }
/* your own: no camera box, the facts take the room */
.co.self { grid-template-columns: minmax(0, 1fr); }
.vit { flex: none; height: 120px; }
dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 13.5px; }
dt { color: var(--tl-dim); }
dd { margin: 0; text-align: right; font-weight: 600; }
.last { min-height: 0; overflow: auto; display: flex; flex-direction: column; gap: 5px; font-size: 13px; }
.last p { display: flex; gap: 10px; margin: 0; }
.last time { flex: none; width: 52px; color: var(--tl-faint); }
.full { margin-top: auto; min-height: 44px; font: inherit; font-weight: 600; color: var(--tl-text); background: none; border: 1px solid var(--tl-line); cursor: pointer; }
@media (max-width: 700px) {
  .co { grid-template: auto minmax(0, 1fr) auto / minmax(0, 1fr); }
  header span { display: none; }
}
</style>
