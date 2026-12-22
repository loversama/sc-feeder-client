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
      <div class="here">
        <span v-if="place.trail.length" class="tl-k">{{ place.trail.join(' / ') }}</span>
        <b class="tl-v v-cell"><PlaceName :id="place.id" :name="place.here" /></b>
      </div>
      <div class="tl-cells facts">
        <div><span class="tl-k">Law</span><b class="tl-v v-fact" :title="where.law">{{ where.law || 'None' }}</b></div>
        <div><span class="tl-k">Weapons</span><b class="tl-v v-fact">{{ where.armistice ? 'Locked' : 'Allowed' }}</b></div>
        <div><span class="tl-k">CrimeStat</span><b class="tl-v v-fact" :class="crime >= 3 ? 'bad' : crime ? 'warn' : ''">{{ crime || 'Clean' }}</b></div>
      </div>
    </div>
    <div v-else-if="personPlace" class="lw">
      <div class="here"><b class="tl-v v-cell"><template v-if="personPlace.near">near </template><PlaceName :id="personPlace.id" :name="personPlace.name" /></b></div>
    </div>
    <NeedsOwnGame v-else text="Location not known" />
  </TlPanel>
</template>

<style scoped>
.lw { height: 100%; display: flex; flex-direction: column; gap: var(--tl-block, 11px); overflow: hidden; }
.here { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.here .tl-v { white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.facts { flex: none; grid-template-columns: minmax(0, 1.45fr) repeat(2, minmax(0, 1fr)); }
.facts > div { display: flex; flex-direction: column; gap: 2px; }
.facts .tl-v { overflow: hidden; text-overflow: ellipsis; }
@container w (min-width: 600px) { .lw { flex-direction: row; align-items: flex-start; } .here { flex: 1; } .facts { flex: 0 1 380px; } }
/* low: the place beside its cells */
@container w (min-width: 400px) and (max-height: 130px) { .lw { flex-direction: row; align-items: center; } .here { flex: 1; } .here .tl-k { white-space: normal; letter-spacing: 0.08em; } .facts { flex: 0 1 auto; grid-template-columns: repeat(3, auto); } .facts .tl-k { letter-spacing: 0.08em; } .facts > div { padding: 5px 9px; } }
@container w (max-height: 100px) and (max-width: 399px) { .lw { gap: 6px; } .here .tl-v { -webkit-line-clamp: 1; } .here .tl-k { display: none; } }
@container w (max-width: 340px) { .facts { grid-template-columns: repeat(3, auto); } .facts .tl-k { letter-spacing: 0; } .facts > div { padding-inline: 8px; } }
@container w (max-width: 250px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } .facts > div:nth-child(2) { display: none; } }
</style>
