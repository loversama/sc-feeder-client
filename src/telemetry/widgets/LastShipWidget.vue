<script setup lang="ts">
/** The ship you got out of, as it was then. Not live: calm, a little dimmed, with its age. Readable from 220 x 150 px. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import ShipScope from '../parts/ShipScope.vue';
import PlaceName from '../parts/PlaceName.vue';
import { buildShip, lvlHull } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { local, now } = useTelemetry();
const last = computed(() => local.value?.lastShip ?? null);
const ship = computed(() => (last.value ? buildShip(last.value.vehicle, undefined) : null));
const gone = computed(() => !!last.value?.destroyedAt);
const age = computed(() => {
  const at = last.value?.destroyedAt ?? last.value?.leftAt;
  if (!at) return '';
  const min = Math.floor((now.value - at) / 60_000);
  const what = gone.value ? 'destroyed' : 'left';
  return min < 1 ? `${what} just now` : min < 120 ? `${what} ${min} min ago` : `${what} ${Math.floor(min / 60)} h ago`;
});
const stood = computed(() => (ship.value?.flight ? (ship.value.landed ? 'Landed' : 'In flight') : ''));
// only what the game gave: a value it never sent has no row
const rows = computed(() => {
  const s = ship.value;
  if (!s) return [];
  const all: { k: string; v: number | null; cls: string }[] = [
    { k: 'Hull', v: s.hull, cls: lvlHull(s.hull) },
    { k: 'Shields', v: s.shields, cls: '' },
    { k: 'Hydrogen', v: s.h2, cls: '' },
    { k: 'Quantum fuel', v: s.qt, cls: '' },
  ];
  return all.filter((r) => r.v !== null);
});
</script>

<template>
  <TlPanel title="Your ship" :tag="gone ? 'Destroyed' : ''" :tone="gone ? 'bad' : 'acc'">
    <div v-if="ship && last" class="ls" :class="{ gone }">
      <div class="dial">
        <ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" compact />
      </div>
      <div class="info">
        <b class="name">{{ ship.name }}</b>
        <strong v-if="stood && !gone" class="state">{{ stood }}</strong>
        <span class="when">{{ age.charAt(0).toUpperCase() + age.slice(1) }}<template v-if="last.place"> · <PlaceName :name="last.place" /></template></span>
        <dl>
          <div v-for="r in rows" :key="r.k"><dt class="tl-k">{{ r.k }}</dt><dd class="tl-v" :class="r.cls">{{ r.v }}%</dd></div>
        </dl>
      </div>
    </div>
  </TlPanel>
</template>

<style scoped>
.ls { height: 100%; display: grid; grid-template-columns: minmax(0, 2fr) minmax(130px, 3fr); align-items: center; gap: 12px; overflow: hidden; }
.dial { width: min(100%, calc(100cqh - 4px)); justify-self: center; opacity: 0.7; }
.gone .dial { opacity: 0.35; filter: grayscale(1); }
.info { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.name { font-size: 15px; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.state { font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--tl-acc); }
.when { font-size: 12px; color: var(--tl-dim); }
dl { margin: 4px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 2px 14px; }
dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
dt, dd { margin: 0; }
dd { font-size: 13px; font-weight: 600; color: var(--tl-text); }
@container w (max-height: 130px) { .dial { display: none; } .ls { grid-template-columns: minmax(0, 1fr); } }
</style>
