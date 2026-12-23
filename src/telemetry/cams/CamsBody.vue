<script setup lang="ts">
/**
 * One opened person on foot: in the gear worn as on the On foot page (the only 3D view on the wall, given back when
 * they are closed), their guns as on the Org card and the rest by name. Gear not known: the grey shape.
 */
import { computed, ref, shallowRef } from 'vue';
import InjuryFigure from '../figure/InjuryFigure.vue';
import OverviewGuns from '../overview/OverviewGuns.vue';
import CamsShape from './CamsShape.vue';
import { useTelemetry } from '../useTelemetry';
import { gearRows, injuryRows, kitKnown, PICTURED } from '../widgets/gear-format';
import { itemName, type ItemNames } from '../../../shared/item-names';
import { kitFromGear } from '../../../shared/telemetry/live-gear';

const props = defineProps<{ gear?: unknown }>();
const { body, realColours } = useTelemetry();

/** The game's names, loaded when the first person is opened. */
const names = shallowRef<ItemNames | null>(null);
void import('../../../shared/data/item-names.json').then((m) => (names.value = m.default as ItemNames));

const kit = computed(() => kitFromGear(props.gear, (cls) => (names.value ? itemName(cls, names.value) : '')) ?? null);
const worn = computed(() => (kit.value ? gearRows(kit.value).filter((r) => r.state === 'worn' && r.name && !PICTURED.has(r.slot)) : []));
const missing = ref(false);
/** Without a figure the injuries are listed. */
const hurt = computed(() => (missing.value ? injuryRows(kit.value?.injuries, 0) : []));
</script>

<template>
  <div class="cb">
    <div class="in" :class="{ known: kit }">
      <div class="fig">
        <InjuryFigure v-if="kit && !missing" :kit="kit" :body="body" :real="realColours" :now="0" @available="(yes) => (missing = !yes)" />
        <CamsShape v-else />
      </div>
      <div v-if="kit" class="side">
        <ul v-if="worn.length || hurt.length">
          <li v-for="i in hurt" :key="i.part" class="inj"><b>{{ i.name }}</b>Tier {{ i.tier }}</li>
          <li v-for="g in worn" :key="g.slot" :title="`${g.label}: ${g.name}`">{{ g.name }}</li>
        </ul>
        <OverviewGuns :gear="gear" />
      </div>
    </div>
    <p v-if="!kitKnown(kit)" class="unknown">Gear not known</p>
  </div>
</template>

<style scoped>
.cb { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; container: cb / size; }
.in { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.fig { position: relative; flex: 1; min-height: 0; } .fig > * { position: absolute; inset: 0; }
.side { flex: 0 0 40%; min-height: 0; display: flex; flex-direction: column; gap: 6px; overflow: hidden; }
ul { flex: none; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 3px 14px; }
li { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--tl-text); padding-left: 8px; border-left: 2px solid var(--tl-faint); }
.inj { grid-column: 1 / -1; border-color: var(--tl-warn); color: var(--tl-warn); font-weight: 700; font-size: 14px; } .inj b { margin-right: 8px; color: var(--tl-text); }
.unknown { flex: none; margin: 0; text-align: center; font-size: 12px; color: var(--tl-faint); }
/* a wide panel: the figure at the left, everything by name beside it */
@container cb (min-width: 420px) { .in.known { flex-direction: row; } .known .side { flex-basis: 52%; } }
</style>
