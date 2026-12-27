<script setup lang="ts">
/** One person aboard: small cam, name, seat, heart line, vitals. The Crew page's row, for any page. */
import CamsPicture from '../cams/CamsPicture.vue';
import CamsTrace from '../cams/CamsTrace.vue';
import VitalMark from '../parts/VitalMark.vue';
import type { Cam } from '../cams/rules/cams';
import type { Mate } from '../cams/rules/tiles';
import { WORD } from '../cams/rules/room';
import { computed } from 'vue';
import { vitalList } from '../../../shared/telemetry/vitals';
const props = defineProps<{ m: Mate; cams: Map<string, Cam>; effect?: boolean; /** Your own row without a picture of yourself: no camera box. */ noCam?: boolean }>();
const vit = computed(() => vitalList(props.m.row).filter((v) => v.pct !== null));
const emit = defineEmits<{ open: []; point: [on: boolean] }>();
const lost = computed(() => props.m.person.state === 'lost');
</script>
<template>
  <button type="button" class="mate" :class="m.person.state" :aria-label="[m.row.name, WORD[m.person.state]].filter(Boolean).join(', ')" @click.stop="emit('open')" @pointerenter="emit('point', true)" @focus="emit('point', true)" @pointerleave="emit('point', false)" @blur="emit('point', false)">
    <span class="in">
      <span v-if="!noCam" class="pic"><CamsPicture :id="m.row.id" :cams="cams" :state="m.person.state" quiet :effect="effect" /></span>
      <span class="body">
        <span class="head"><b>{{ m.row.name }}</b><small>{{ m.row.role || m.row.seat || 'Crew' }}</small><em v-if="WORD[m.person.state]">{{ WORD[m.person.state] }}</em></span>
        <span v-if="m.person.bpm && !lost" class="pulse" :class="m.person.heart"><VitalMark kind="heart" shape="row" :value="m.person.bpm" :level="m.person.heart" :word="false" /><span class="trace"><CamsTrace :bpm="m.person.bpm" /></span></span>
        <span class="vit"><VitalMark v-for="v in vit" :key="v.key" :kind="v.key" shape="row" :value="lost ? null : v.pct" :level="lost ? 'na' : v.level" /></span>
      </span>
    </span>
  </button>
</template>
<style scoped>
.mate { container: mate / size; min-width: 0; min-height: 0; padding: 0; text-align: left; font: inherit; color: inherit; background: none; border: 0; border-top: 1px solid var(--tl-line-soft); cursor: pointer; }
.pic :deep(.stamp) { inset: auto 4px 4px auto; }
.mate.down { box-shadow: inset 3px 0 0 var(--tl-bad); } .mate.hurt { box-shadow: inset 3px 0 0 var(--tl-warn); }
.in { height: 100%; display: flex; align-items: center; gap: 14px; padding: 8px 12px 8px 8px; }
.pic { flex: none; aspect-ratio: 16 / 9; height: min(100%, calc(38cqw * 9 / 16)); display: grid; }
.body { flex: 1; min-width: 0; align-self: stretch; display: flex; flex-direction: column; justify-content: center; gap: clamp(3px, 3cqh, 10px); }
.head { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.head b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 14px; color: #fff; }
.head small { flex: none; font-size: 10px; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-dim); }
.head em { margin-left: auto; flex: none; font-style: normal; font-size: 10.5px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-bad); }
.pulse { position: relative; display: block; --vm-size: 14px; --vm-font: 15px; color: var(--tl-heart); } .pulse.warn { color: var(--tl-warn); } .pulse.bad { color: var(--tl-bad); }
.pulse :deep(.vm) { grid-template-columns: auto minmax(0, 1fr) auto; }
.trace { position: absolute; left: 24px; right: 68px; top: 50%; height: 22px; margin-top: -11px; contain: strict; --trace-bg: #17171c; }
.vit { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: clamp(3px, 3cqh, 10px) 18px; --vm-size: 13px; --vm-font: 13px; }
/* not high for the heart's own line: it joins the name, the four vitals stand side by side */
@container mate (max-height: 104px) { .in { padding-block: 5px; } .body { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; gap: 3px 10px; } .vit { grid-column: 1 / -1; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 3px 10px; } .vit :deep(.w) { display: none; } .trace { display: none; } .pulse :deep(.vm.vm-row) { container-type: normal; display: flex; align-items: center; gap: 5px; } .pulse :deep(.bar) { display: none; } }
@container mate (max-width: 460px) { .pic { height: min(100%, calc(34cqw * 9 / 16)); } .vit :deep(.w) { display: none; } }
/* low: health and oxygen; water and food only when something is wrong with them */
@container mate (max-height: 74px) { .in { padding-block: 3px; } .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); } .vit :deep([data-vital='water']:not(.warn, .bad)), .vit :deep([data-vital='food']:not(.warn, .bad)) { display: none; } }
/* a narrow row: the name keeps its place, the heart is its number, the seat and the moving line go */
@container mate (max-width: 400px) { .in { gap: 8px; padding-right: 8px; } .pic { height: min(100%, calc(26cqw * 9 / 16)); } .trace, .head small { display: none; } .body { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-content: center; gap: 2px 8px; } .vit { grid-column: 1 / -1; gap: 3px 10px; } .pulse { --vm-size: 12px; --vm-font: 13px; } .pulse :deep(.vm.vm-row) { container-type: normal; display: flex; align-items: center; gap: 5px; } .pulse :deep(.bar) { display: none; } }
@container mate (max-width: 260px) { .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); column-gap: 6px; --vm-size: 11px; --vm-font: 12px; } .vit :deep(.vm.vm-row) { column-gap: 2px; } .vit :deep(small) { margin-left: 0; font-size: 9px; } .in { gap: 5px; padding-inline: 4px 5px; } .pic :deep(.none b) { font-size: 7.5px; letter-spacing: 0; } .vit :deep([data-vital='water']:not(.warn, .bad)), .vit :deep([data-vital='food']:not(.warn, .bad)) { display: none; } }
/* room beside the name for the heart's line, and under it for the vitals with their words, two by two */
@container mate (min-width: 440px) and (min-height: 68px) and (max-height: 104px) { .body { grid-template-columns: auto minmax(0, 1fr); } .trace { display: block; } .head small { display: inline; } .pulse :deep(.vm.vm-row) { justify-content: space-between; } .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 18px; } .vit :deep(.w) { display: inline; } .vit :deep([data-vital]) { display: grid; } }
@container mate ((max-width: 320px) or ((max-width: 400px) and (min-height: 68px))) { .vit { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 3px 8px; } }
@container mate (max-aspect-ratio: 4 / 3) and (min-height: 320px) { .in { flex-direction: column; padding: 10px; align-items: stretch; } .pic { width: 100%; height: auto; max-height: 62cqh; } .body { gap: 16px; } .head b { font-size: 16px; } .pulse { --vm-size: 18px; --vm-font: 22px; } .vit { gap: 14px 22px; --vm-size: 15px; --vm-font: 15px; } }
</style>
