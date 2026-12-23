<script setup lang="ts">
/** Where you are, whose law applies, and whether weapons are locked there. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import PlaceName from '../parts/PlaceName.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { placeText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { local, personPlace } = useTelemetry();
const where = computed(() => local.value?.where ?? null);
const place = computed(() => (where.value ? placeText(where.value) : null));
const crime = computed(() => local.value?.crime ?? 0);
</script>

<template>
  <TlPanel title="Location" :tag="where?.armistice ? 'Armistice' : ''">
    <div v-if="where && place" class="lw">
      <div class="here" :class="{ long: place.here.length > 16 }">
        <span v-if="place.trail.length" class="tl-k trail"><template v-for="(t, i) in place.trail" :key="t"><span :class="{ wider: i < place.trail.length - 1 }">{{ t }}{{ i < place.trail.length - 1 ? ' / ' : '' }}</span></template></span>
        <b class="tl-v v-cell"><PlaceName :id="place.id" :name="place.here" /></b>
      </div>
      <div class="tl-cells facts">
        <div><span class="tl-k">Law</span><b class="tl-v v-fact" :title="where.law">{{ where.law || 'None' }}</b></div>
        <div><span class="tl-k">Weapons</span><b class="tl-v v-fact">{{ where.armistice ? 'Locked' : 'Allowed' }}</b></div>
        <div><span class="tl-k">CrimeStat</span><b class="tl-v v-fact" :class="crime >= 3 ? 'bad' : crime ? 'warn' : ''">{{ crime || 'Clean' }}</b></div>
      </div>
    </div>
    <div v-else-if="personPlace" class="lw">
      <div class="here" :class="{ long: personPlace.name.length > 16 }"><b class="tl-v v-cell"><template v-if="personPlace.near">near </template><PlaceName :id="personPlace.id" :name="personPlace.name" /></b></div>
    </div>
    <NeedsOwnGame v-else text="Location not known" />
  </TlPanel>
</template>

<style scoped>
.lw { height: 100%; display: flex; flex-direction: column; gap: var(--tl-block, 11px); overflow: hidden; }
.here { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.here .tl-v { white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.trail { white-space: normal; }
/* the cells at the bottom edge */
.facts { flex: none; margin-top: auto; grid-template-columns: minmax(0, 1.45fr) repeat(2, minmax(0, 1fr)); }
.facts > div { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.facts .tl-v { white-space: normal; overflow-wrap: anywhere; }
/* low: the place beside its cells, the frame closed inside the panel */
@container w (min-width: 400px) and (max-height: 130px) {
  .lw { flex-direction: row; align-items: center; }
  .here { flex: 1; gap: 1px; }
  .here .tl-v { -webkit-line-clamp: 1; }
  .facts { flex: 0 1 auto; margin-top: 0; grid-template-columns: repeat(3, auto); }
  .facts .tl-k { letter-spacing: 0.08em; }
  .facts > div { padding: 3px 9px; gap: 1px; }
  .facts .tl-v { white-space: nowrap; }
}
/* a large box: the place large at the top, the cells stay at the bottom */
@container w (min-width: 600px) and (min-height: 150px) { .here .tl-v { font-size: 28px; } }
/* a high box: the name stands in the middle of the room above the cells */
@container w (min-height: 180px) {
  .here { flex: 1; min-height: 0; justify-content: center; }
  .here .tl-v { font-size: 34px; line-height: 1.12; }
  .here.long .tl-v { font-size: 24px; }
}
/* one of the two is dropped before either is cut */
@container w (max-width: 559px) and (max-height: 130px) { .trail .wider { display: none; } }
@container w (max-height: 100px) and (max-width: 399px) { .lw { gap: 6px; } .here .tl-v { -webkit-line-clamp: 1; } .trail { display: none; } }
/* low and too narrow to stand side by side: the place on one line, every value on one, and less room when lower */
@container w (max-width: 399px) and (max-height: 100px) {
  .lw { gap: 3px; }
  .facts { grid-template-columns: minmax(max-content, 1.45fr) repeat(2, minmax(max-content, 1fr)); }
  .facts .tl-v { white-space: nowrap; line-height: 17px; }
}
@container w (max-width: 399px) and (max-height: 78px) { .facts > div { padding: 2px 9px; gap: 0; } }
@container w (max-width: 340px) { .facts { grid-template-columns: minmax(0, 1.4fr) auto auto; } .facts .tl-k { letter-spacing: 0; } .facts > div { padding-inline: 8px; } }
@container w (max-width: 250px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } .facts > div:nth-child(2) { display: none; } }
</style>
