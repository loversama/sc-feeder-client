<script setup lang="ts">
/**
 * One opened person on foot: in the gear worn as on the On foot page (the only 3D view on the wall, given back when
 * they are closed), their guns as on the Org card and the rest by name. Gear not known: the grey shape.
 */
import { computed, ref, shallowRef } from 'vue';
import InjuryFigure from '../figure/InjuryFigure.vue';
import OverviewGuns from '../overview/OverviewGuns.vue';
import { gunsOf } from '../overview/rules';
import CamsShape from './CamsShape.vue';
import { useBodyOf } from './self-body';
import LastShipMini from '../parts/LastShipMini.vue';
import { useTelemetry } from '../useTelemetry';
import { gearRows, injuryRows, kitKnown, PICTURED } from '../widgets/gear-format';
import { itemName, type ItemNames } from '../../../shared/item-names';
import { kitFromGear } from '../../../shared/telemetry/live-gear';

const props = defineProps<{ gear?: unknown; /** Who this is. */ who?: string; /** It is you. */ self?: boolean; /** The ship they got out of, and whether somebody is still in it. */ left?: unknown; live?: boolean; now?: number }>();
const { realColours } = useTelemetry();
const body = useBodyOf(() => ({ id: props.who, gear: props.gear, self: props.self }));

/** The game's names, loaded when the first person is opened. */
const names = shallowRef<ItemNames | null>(null);
void import('../../../shared/data/item-names.json').then((m) => (names.value = m.default as ItemNames));

const kit = computed(() => kitFromGear(props.gear, (cls) => (names.value ? itemName(cls, names.value) : '')) ?? null);
const worn = computed(() => (kit.value ? gearRows(kit.value).filter((r) => r.state === 'worn' && r.name && !PICTURED.has(r.slot)) : []));
/** Every gun gets its line. */
const guns = computed(() => gunsOf(props.gear).length);
/** Listed where the figure does not name them: where the drawn person stands (2D, or no model yet) and on a figure too narrow for labels. */
const crowded = ref(false);
const hurt = computed(() => (crowded.value ? injuryRows(kit.value?.injuries, 0) : []));
</script>

<template>
  <div class="cb">
    <div class="in" :class="{ known: kit }">
      <div class="fig">
        <InjuryFigure v-if="kit" :kit="kit" :body="body" :real="realColours" :now="0" @crowded="crowded = $event" />
        <CamsShape v-else :body="body" :known="kitKnown(kit)" />
      </div>
      <div class="side">
        <p v-if="!kitKnown(kit)" class="unknown">Gear not known</p>
        <!-- injuries share lines, so that six of them take no more room than two or three names -->
        <ul v-if="hurt.length" class="hurts">
          <li v-for="i in hurt" :key="i.part" class="inj"><b>{{ i.name }}</b>Tier {{ i.tier }}</li>
        </ul>
        <ul v-if="worn.length">
          <li v-for="g in worn" :key="g.slot" :title="`${g.label}: ${g.name}`">{{ g.name }}</li>
        </ul>
        <OverviewGuns v-if="kit && guns" :gear="gear" :style="{ minHeight: `${guns * 28}px` }" />
      </div>
    </div>
    <LastShipMini v-if="left" class="left-ship" :ship="left" :live="live" :now="now" />
  </div>
</template>

<style scoped>
.cb { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 6px; container: cb / size; }
.in { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: 8px; }
.fig { position: relative; flex: 1; min-height: 0; } .fig > * { position: absolute; inset: 0; }
.side { flex: 0 1 auto; max-height: 52%; min-height: 0; display: flex; flex-direction: column; gap: 6px; overflow: hidden; }
/* one name a line, on a second line before it is cut */
ul { flex: none; margin: 0; padding: 0; list-style: none; display: grid; grid-template-columns: minmax(0, 1fr); gap: 3px 14px; }
li { min-width: 0; overflow-wrap: anywhere; line-height: 1.3; color: var(--tl-text); padding-left: 8px; border-left: 2px solid var(--tl-faint); }
.hurts { display: flex; flex-wrap: wrap; gap: 3px 10px; }
.inj { border-color: var(--tl-warn); color: var(--tl-warn); font-weight: 700; font-size: 14px; white-space: nowrap; } .inj b { margin-right: 5px; color: var(--tl-text); }
.side :deep(.guns) { flex: none; }
.unknown { flex: none; margin: 0; text-align: center; font-size: 13px; color: var(--tl-faint); }
.left-ship { flex: none; border-top: 1px solid var(--tl-line-soft); padding-top: 6px; height: 50px; }
/* little height: the names two to a line, where they stay whole */
@container cb (max-height: 439px) and (min-width: 380px) { ul { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
/* wide enough (three quarters of its height): the figure at the left, everything by name beside it */
@container cb (min-aspect-ratio: 13 / 20) and (min-width: 340px) {
  .in { flex-direction: row; align-items: stretch; } .side { flex: 0 1 52%; max-height: none; justify-content: safe center; } ul { grid-template-columns: minmax(0, 1fr); }
}
</style>
