<script setup lang="ts">
/** Where there is no compass (open space, on foot): who is how far, without any direction. */
import { cutName, markerFar, type CompassState } from '../../../shared/location/compass';

defineProps<{ state: CompassState; under: boolean }>();
</script>

<template>
  <div class="list" :class="{ under, alone: state.list }">
    <div class="rows">
      <div v-for="m in state.markers" :key="m.key" class="row" :class="[m.kind, { stale: m.stale }]">
        <b />
        <span class="name">{{ cutName(m.label, 20) }}<template v-if="m.more"> +{{ m.more }}</template></span>
        <span class="far"><template v-if="m.dir">{{ m.dir }} · </template>{{ markerFar(m) }}</span>
      </div>
      <div v-if="state.more" class="rest">+{{ state.more }}</div>
    </div>
  </div>
</template>

<style scoped>
@font-face { font-family: 'Compass Inter'; src: url('../../telemetry/fonts/inter-latin-wght-normal.woff2') format('woff2'); font-weight: 100 900; font-display: block; }
.list {
  position: absolute;
  top: 0;
  left: 0;
  width: 520px;
  /* under the resting strip */
  margin-top: 36px;
  display: flex;
  justify-content: center;
  font-family: 'Compass Inter', 'Segoe UI', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  font-size: 12px;
  line-height: 18px;
  color: #ececf1;
  user-select: none;
}
/* no strip above it */
.list.alone {
  margin-top: 0;
}
/* under the route box */
.list.under {
  top: 98px;
  margin-top: 0;
}
.rows {
  min-width: 190px;
  padding: 3px 10px 4px;
  background: rgba(11, 11, 14, 0.82);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-top: 2px solid var(--th-acc, rgb(132, 132, 252));
}
.row {
  display: flex;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.row b {
  width: 6px;
  height: 6px;
  transform: rotate(45deg);
  background: #4ade80;
  box-shadow: 0 0 0 1px #000;
}
.row.mission b {
  width: 9px;
  height: 8px;
  margin: 0 -1.5px;
  transform: none;
  background: #fbbf24;
  box-shadow: none;
  clip-path: polygon(0 0, 100% 0, 50% 100%);
}
.row.place b {
  background: #a1a1ae;
}
.row.org b {
  background: #60a5fa;
}
.row.planet b {
  width: 4px;
  height: 4px;
  transform: none;
  border: 2px solid #9fb0c8;
  border-radius: 50%;
  background: none;
  box-shadow: none;
  margin: 0 -1px;
}
.row.moon b {
  width: 8px;
  height: 8px;
  margin: 0 -1px;
  transform: none;
  border-radius: 50%;
  background: none;
  box-shadow: inset -3px 1px 0 0 #9fb0c8;
}
.row.gate b {
  width: 3px;
  height: 9px;
  margin: 0 -0.5px;
  transform: none;
  border: solid #9fb0c8;
  border-width: 0 2px;
  background: none;
  box-shadow: none;
}
.row.planet .name,
.row.moon .name,
.row.gate .name {
  font-weight: 500;
  color: #aab4c6;
}
.row.stale b {
  background: #8b8b96;
}
.name {
  font-weight: 600;
}
.far {
  margin-left: auto;
  padding-left: 14px;
  color: #b4b4c0;
}
.row.stale .name {
  color: #a1a1ae;
}
.rest {
  text-align: right;
  color: #b4b4c0;
  font-size: 11px;
}
</style>
