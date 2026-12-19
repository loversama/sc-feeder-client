<script setup lang="ts">
/** Where you are, whose law applies, and whether weapons are locked there. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import PlaceName from '../parts/PlaceName.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { placeText } from './local-format';
import { useTelemetry } from '../useTelemetry';

const { local } = useTelemetry();
const where = computed(() => local.value?.where ?? null);
const place = computed(() => (where.value ? placeText(where.value) : null));
const crime = computed(() => local.value?.crime ?? 0);
</script>

<template>
  <TlPanel title="Location" :tag="where?.armistice ? 'Armistice' : ''">
    <div v-if="where && place" class="lw">
      <div class="here">
        <span v-if="place.trail.length" class="trail">{{ place.trail.join(' / ') }}</span>
        <b class="tl-v"><PlaceName :id="place.id" :name="place.here" /></b>
      </div>
      <div class="facts">
        <div><span class="tl-k">Law</span><b class="tl-v" :title="where.law">{{ where.law || 'None' }}</b></div>
        <div><span class="tl-k">Weapons</span><b class="tl-v">{{ where.armistice ? 'Locked' : 'Allowed' }}</b></div>
        <div><span class="tl-k">CrimeStat</span><b class="tl-v" :class="crime >= 3 ? 'bad' : crime ? 'warn' : ''">{{ crime || 'Clean' }}</b></div>
      </div>
    </div>
    <NeedsOwnGame v-else text="Your location shows here in the game (Star Citizen 5.0.205 or newer)." />
  </TlPanel>
</template>

<style scoped>
.lw { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr) auto; gap: 8px; }
.here { display: flex; flex-direction: column; justify-content: center; min-width: 0; min-height: 0; }
.trail { font-size: clamp(12px, 8cqh, 15px); color: var(--tl-dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.here .tl-v { font-size: clamp(18px, min(20cqh, 9cqw), 44px); line-height: 1.12; white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.facts { display: grid; grid-template-columns: minmax(0, 1.45fr) repeat(2, minmax(0, 1fr)); gap: 1px; padding: 1px; }
.facts > div { display: flex; flex-direction: column; padding: clamp(2px, 3cqh, 8px) 10px; min-width: 0; box-shadow: 0 0 0 1px var(--tl-line-soft); }
.facts .tl-v { font-size: clamp(13px, min(9cqh, 3.6cqw), 19px); line-height: 1.2; font-weight: 600; overflow: hidden; text-overflow: ellipsis; }
@container w (max-height: 88px) { .here .tl-v { -webkit-line-clamp: 1; } .trail { display: none; } }
@container w (max-width: 340px) { .facts { grid-template-columns: repeat(3, auto); } .facts .tl-k { letter-spacing: 0; } .facts > div { padding-inline: 8px; } }
@container w (max-width: 250px) { .facts { grid-template-columns: repeat(2, minmax(0, 1fr)); } .facts > div:nth-child(2) { display: none; } }
</style>
