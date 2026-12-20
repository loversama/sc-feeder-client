<script setup lang="ts">
/**
 * The little ship panel's head: dial (top view + shield ring), model, crew count, hull and shields.
 * Used by the in-game overlay and by the Telemetry page's Org and Party views, which sets the --sh-* colours.
 */
import { shipLabel } from '../../../shared/overlay/overlay-format';
import type { OverlayShip } from '../../../shared/overlay/overlay-resolve';
import ShipDial from './ShipDial.vue';

withDefaults(defineProps<{ ship: OverlayShip; crew: number; /** crew names on one line, when the crew is folded away */ names?: string; compact?: boolean }>(), { names: '', compact: false });
const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n)}%`);
</script>

<template>
  <div class="ship-head" :class="{ compact }">
    <ShipDial :class-name="ship.className" :faces="ship.faces" :shields="ship.shields" :hull="ship.hull" :size="compact ? 40 : 64" />
    <div class="ship-info">
      <div class="ship-name">
        <span class="model" :title="shipLabel(ship.className).model">{{ shipLabel(ship.className).model }}</span>
        <span class="maker">{{ shipLabel(ship.className).maker }}</span>
        <span class="crew-count">{{ crew }} crew</span>
      </div>
      <div class="ship-stats">
        <span><b>Hull</b> <em :class="{ bad: ship.hull !== null && ship.hull < 25 }">{{ pct(ship.hull) }}</em></span>
        <span><b>Shld</b> <em :class="{ bad: ship.shields !== null && ship.shields <= 0 }">{{ pct(ship.shields) }}</em></span>
      </div>
      <div v-if="names" class="crew-inline">{{ names }}</div>
    </div>
  </div>
</template>

<style scoped>
.ship-head { display: flex; gap: 10px; align-items: center; padding: 6px 10px 6px 6px; }
.ship-head.compact { padding: 3px 8px 3px 4px; gap: 8px; }
.ship-info { flex: 1; min-width: 0; }
.ship-name { display: flex; align-items: baseline; gap: 6px; }
.ship-stats b,
.maker,
.crew-count { font-size: 9.5px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; }
.model { font-size: 13px; font-weight: 700; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.maker { color: var(--sh-faint, #6c6c7a); }
.crew-count { margin-left: auto; color: var(--sh-dim, #a1a1ae); white-space: nowrap; }
.ship-stats { display: flex; gap: 10px; margin-top: 3px; }
.ship-stats span { white-space: nowrap; }
.ship-stats b { color: var(--sh-faint, #6c6c7a); margin-right: 2px; }
.ship-stats em { font-style: normal; font-size: 12px; font-weight: 600; color: var(--sh-text, #ececf1); }
.ship-stats em.bad { color: var(--sh-bad, #f87171); }
.compact .ship-stats { margin-top: 1px; }
.crew-inline { margin-top: 3px; font-size: 11px; color: var(--sh-dim, #a1a1ae); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
</style>
