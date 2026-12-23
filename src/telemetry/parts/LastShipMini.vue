<script setup lang="ts">
/**
 * The ship somebody on foot got out of, as one thin row for a card: ring, name, hull, shields, age. Faded as they
 * left it, solid with LIVE while somebody aboard still reports, "Lost" in red. Readable from 220 x 44 px.
 */
import { computed } from 'vue';
import ShipScope from './ShipScope.vue';
import { lvlHull } from '../../../shared/telemetry/live-model';
import { lastShipFromBoard, shortAge } from '../../../shared/telemetry/last-ship';

/** `ship` as the board sends it; `live` = some live player on the board has its shipKey. */
const props = defineProps<{ ship: unknown; live?: boolean; now?: number }>();
const s = computed(() => lastShipFromBoard(props.ship));
const state = computed(() => (s.value?.lost ? 'Lost' : props.live ? 'Live' : shortAge(s.value?.leftAt ?? 0, props.now ?? Date.now())));
</script>

<template>
  <div v-if="s" class="lsm" :class="{ faded: !live && !s.lost, lost: s.lost }">
    <div class="scope-box"><ShipScope :class-name="s.className" :name="s.name" :hull="s.hull" :shields="s.shields" :faces="s.faces" compact /></div>
    <b>{{ s.name }}</b>
    <span class="tl-k">Hull</span><b class="tl-v v-row" :class="lvlHull(s.hull)">{{ s.hull ?? '—' }}<small v-if="s.hull !== null">%</small></b>
    <span class="tl-k">Shields</span><b class="tl-v v-row"><template v-if="s.shields === 0">{{ s.lost ? 'Down' : 'Off' }}</template><template v-else>{{ s.shields ?? '—' }}<small v-if="s.shields !== null">%</small></template></b>
    <em class="tl-state">{{ state }}</em>
  </div>
</template>

<style scoped>
.lsm { container: lsm / inline-size; display: flex; align-items: center; gap: 7px; height: 44px; min-width: 0; }
.scope-box { flex: none; width: 40px; height: 40px; overflow: hidden; }
.lsm > b:first-of-type { flex: 1; min-width: 0; font-size: 12.5px; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.faded .scope-box { opacity: 0.55; }
.faded > b { color: var(--tl-dim) !important; }
.lsm.lost em { color: var(--tl-bad); }
@container lsm (max-width: 300px) { .lsm .tl-k { display: none; } }
</style>
