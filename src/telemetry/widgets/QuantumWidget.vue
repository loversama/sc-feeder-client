<script setup lang="ts">
/** The quantum trip in full: countdown and distance during a jump, spool and calibration before it. */
import { computed } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import TlBar from '../parts/TlBar.vue';
import TripLine from '../parts/TripLine.vue';
import NeedsOwnGame from '../parts/NeedsOwnGame.vue';
import { pc } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { local, ship, now } = useTelemetry();
const q = computed(() => local.value?.quantum ?? null);
const trip = computed(() => local.value?.trip ?? null);
const TAG: Record<string, string> = { travelling: 'In transit', aligning: 'Aligning', cooldown: 'Cooldown', arrived: 'Arrived', interrupted: 'Interrupted', charging: 'Charging', ready: 'Ready', idle: 'NAV' };
const charging = computed(() => ['idle', 'charging', 'ready', 'cooldown'].includes(trip.value?.stage ?? ''));
</script>

<template>
  <TlPanel title="Quantum trip" :tag="trip ? (TAG[trip.stage] ?? '') : ''" :tone="trip?.stage === 'interrupted' ? 'warn' : 'acc'">
    <div v-if="q && trip && trip.stage !== 'none'" class="qw" :class="{ charging }">
      <TripLine big :trip="trip" :now="now" :spool="q.spool" :calibration="q.calibration" />
      <div v-if="charging" class="gs">
        <div class="g"><span class="tl-k">Spool</span><TlBar :pct="q.spool" /><b class="tl-v">{{ pc(q.spool) }}</b></div>
        <div class="g"><span class="tl-k">Calibration</span><TlBar :pct="q.calibration" /><b class="tl-v">{{ pc(q.calibration) }}</b></div>
      </div>
    </div>
    <NeedsOwnGame v-else :text="q ? 'Switch to NAV mode to plan a jump.' : ship ? 'This ship reports no quantum drive.' : 'Your quantum trips show here in a ship.'" />
  </TlPanel>
</template>

<style scoped>
.qw { height: 100%; display: grid; grid-template-rows: minmax(0, 1fr); gap: clamp(6px, 5cqh, 20px); }
.charging { grid-template-rows: minmax(0, 1fr) auto; }
.gs { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 4px 22px; }
.g { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 10px; }
.g .tl-v { min-width: 4ch; text-align: right; font-size: 13px; }
@container w (max-width: 460px) { .g .tl-v { display: none; } .gs { gap: 4px 14px; } }
@container w (max-height: 120px) { .gs { display: none; } .charging { grid-template-rows: minmax(0, 1fr); } }
</style>
