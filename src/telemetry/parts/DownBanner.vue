<script setup lang="ts">
/** Downed or dead: a strip across the top that says it once, with what led to it. The widgets stay put. */
import { computed } from 'vue';
import { agoText, clockTime, evText, IC } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { row, events, now, own } = useTelemetry();
const SELF = ['game_actor_downed', 'player_downed', 'game_actor_dead', 'player_dead'];
const info = computed(() => {
  const r = row.value;
  const dead = r.condition === 'dead';
  const who = own.value ? 'You' : r.name;
  const at = r.conditionAt ? Date.parse(r.conditionAt) : 0;
  const cause = events.value.find((e) => ['vehicle_damaged', 'shields_down', 'low_oxygen', 'low_health'].includes(e.type) && !SELF.includes(e.type) && at && at - Date.parse(e.at) < 60_000 && at - Date.parse(e.at) >= 0);
  return {
    title: dead ? 'Dead' : 'Downed',
    icon: dead ? IC.skull : IC.alert,
    text: dead ? `${who} died.` : own.value ? 'You are down and need a medic.' : `${who} is down and needs a medic.`,
    when: r.conditionAt ? `${clockTime(r.conditionAt)}, ${agoText(now.value, r.conditionAt).replace(/^(\d.*)$/, '$1 ago').replace('now', 'just now')}` : '',
    cause: cause ? `Just before: ${evText(cause.summary)}` : '',
  };
});
</script>

<template>
  <div class="down" role="alert">
    <svg class="tl-ic" viewBox="0 0 24 24"><path :d="info.icon" /></svg>
    <b>{{ info.title }}</b><span>{{ info.text }}</span><span v-if="info.cause" class="cause">{{ info.cause }}</span><time>{{ info.when }}</time>
  </div>
</template>

<style scoped>
.down { flex: none; display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; padding: 9px 16px; background: var(--tl-alarm); color: var(--tl-on-alarm); font-size: 13.5px; font-weight: 600; }
.down .tl-ic { width: 22px; height: 22px; stroke-width: 2.1; }
.down b { font-size: 19px; font-weight: 800; letter-spacing: 0.02em; }
.cause { font-weight: 500; }
time { margin-left: auto; font-weight: 600; }
</style>
