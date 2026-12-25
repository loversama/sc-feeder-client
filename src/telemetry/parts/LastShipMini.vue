<script setup lang="ts">
/**
 * The ship somebody on foot got out of, as one thin row for a card: ring, name and age on one row, hull and shields under them. Faded as they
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
    <!-- one box: the person panel places the parts of this strip itself when it is narrow -->
    <div class="top"><b class="name" :title="s.name">{{ s.name }}</b><em class="tl-state">{{ state }}</em></div>
    <p>
      <template v-if="s.hull !== null"><span class="tl-k">Hull</span><b class="tl-v v-row" :class="lvlHull(s.hull)">{{ s.hull }}<small>%</small></b></template>
      <template v-if="s.shields !== null"><span class="tl-k">Shields</span><b class="tl-v v-row"><template v-if="s.shields === 0">{{ s.lost ? 'Down' : 'Off' }}</template><template v-else>{{ s.shields }}<small>%</small></template></b></template>
    </p>
  </div>
</template>

<style scoped>
.lsm { container: lsm / inline-size; display: grid; grid-template-columns: 40px minmax(0, 1fr) auto; grid-template-rows: repeat(2, 20px); align-content: center; align-items: center; column-gap: 7px; height: 44px; min-width: 0; }
.scope-box { grid-row: 1 / 3; width: 40px; height: 40px; overflow: hidden; }
.top { grid-column: 2 / -1; display: flex; align-items: center; gap: 7px; min-width: 0; }
.name { flex: 1; min-width: 0; font-size: 12.5px; color: var(--tl-strong); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.faded .scope-box { opacity: 0.55; }
p { grid-column: 2 / -1; display: flex; align-items: baseline; gap: 5px; margin: 0; min-width: 0; white-space: nowrap; overflow: hidden; } p .tl-k { font-size: 9px; letter-spacing: 0.04em; } p .tl-k ~ .tl-k { margin-left: 4px; } p b { font-size: 12px; }
.faded .name, .faded p b { color: var(--tl-dim) !important; }
.lsm.lost em { color: var(--tl-bad); }
/* too narrow for hull and shields whole: one line, the ship and its age */
@container lsm (max-width: 169px) { p { display: none; } .top { grid-row: 1 / 3; } }
/* too narrow for both: the words stay, the ring goes */
@container lsm (max-width: 189px) { .scope-box { display: none; } .top, p { grid-column: 1 / -1; } }
</style>
