<script lang="ts">
/** The drawings in front of a reading's name, by the reading's key. A state or a word has none. */
const PATHS: Record<string, string> = {
  alt: 'M3 20.5h18M12 3.5v11M8 11l4 4 4-4',
  climb: 'M4 17l6-6 4 4 6-8M15 7h5v5',
  hdg: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM15.5 8.5l-2 5-5 2 2-5z',
  g: 'M12 3v18M6 9l6-6 6 6M6 15l6 6 6-6',
  speed: 'M4 17a8.5 8.5 0 1 1 16 0M12 15l4-5',
  boost: 'M5 18l7-6-7-6M12.5 18l7-6-7-6',
  gear: 'M12 3v8M8 11h8M12 11l-4 7M12 11l4 7M5 20h5M14 20h5',
  vtol: 'M4 5h16M8 5v5M16 5v5M8 13.5v7M5.5 18 8 20.5l2.5-2.5M16 13.5v7M13.5 18l2.5 2.5 2.5-2.5',
  h2: 'M12 3s-6.5 7.2-6.5 11.5a6.5 6.5 0 0 0 13 0C18.5 10.2 12 3 12 3z',
  qt: 'M12 9.8a2.2 2.2 0 1 0 0 4.4 2.2 2.2 0 0 0 0-4.4zM3 12c0-2.4 4-4.3 9-4.3s9 1.9 9 4.3-4 4.3-9 4.3S3 14.4 3 12zM12 2.5v3M12 18.5v3',
  at: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  far: 'M3 12h18M6.5 8.5 3 12l3.5 3.5M17.5 8.5 21 12l-3.5 3.5',
};
PATHS.eta = PATHS.at;
</script>

<script setup lang="ts">
defineProps<{ kind: string }>();
</script>

<template>
  <svg v-if="PATHS[kind]" class="ri" viewBox="0 0 24 24" aria-hidden="true"><path :d="PATHS[kind]" /></svg>
</template>

<style scoped>
.ri { display: inline-block; flex: none; width: 13px; height: 13px; margin: -2px 6px -2px 0; vertical-align: -2px; fill: none; stroke: var(--tl-dim); stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
</style>
