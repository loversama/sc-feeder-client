<script setup lang="ts">
/**
 * The foot of a card or tile: Place under the left column, Flight and Last under the right one. Each is cut with "…"
 * in its own column, the whole text on hover. `flight` null: no such cell, and Last has the room. The columns are
 * the parent's `--cols`, so they stand under its own.
 */
withDefaults(defineProps<{ place: string; last: string; flight?: string | null; flightLabel?: string }>(), { flight: null, flightLabel: 'Flight' });
</script>

<template>
  <div class="foot">
    <p class="kv"><small>Place</small><b :title="place">{{ place || '—' }}</b></p>
    <div class="rest">
      <p v-if="flight !== null" class="kv"><small>{{ flightLabel }}</small><b>{{ flight || '—' }}</b></p>
      <p class="kv last"><small>Last</small><b :title="last">{{ last || '—' }}</b></p>
    </div>
  </div>
</template>

<style scoped>
.foot { display: grid; grid-template-columns: var(--cols, minmax(0, 48fr) minmax(0, 52fr)); column-gap: 14px; align-items: center; min-width: 0; border-top: 1px solid var(--tl-line-soft); }
p { margin: 0; }
small { font-size: 10px; font-weight: 700; letter-spacing: 0.16em; text-transform: uppercase; color: var(--tl-faint); white-space: nowrap; }
.rest { display: flex; gap: 14px; min-width: 0; }
.kv { display: flex; flex-direction: column; min-width: 0; }
.kv b { font-size: 12.5px; color: #fff; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.rest .kv:not(.last) { flex: none; }
.rest .last { margin-left: auto; text-align: right; }
</style>
