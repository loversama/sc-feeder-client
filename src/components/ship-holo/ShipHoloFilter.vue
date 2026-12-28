<script setup lang="ts">
/**
 * The ship line drawing: an SVG filter that turns a top view picture into a tinted body, traced panel lines and a
 * bright outline. Goes inside <defs>. Colours: --holo (body) and --holo-hi (lines) of the drawing around it.
 * `fine`: a dark hull, thin lines and a soft light around it, for makers' dials that ask for it. The light is part of the same
 * filter, so it is painted once with the ship and never while the compass turns.
 */
defineProps<{ id: string; fine?: boolean; glow?: number; solid?: boolean }>();
</script>

<template>
  <filter :id="id" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">
    <feConvolveMatrix in="SourceGraphic" order="3" kernelMatrix="-1 -1 -1 -1 8 -1 -1 -1 -1" preserveAlpha="true" result="lap" />
    <feColorMatrix in="lap" type="matrix" :values="fine ? '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.5 1.5 1.5 0 -0.3' : '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  1.6 1.6 1.6 0 -0.12'" result="linesA" />
    <feComposite in="linesA" in2="SourceAlpha" operator="in" result="linesIn" />
    <feFlood class="f-line" result="lineFill" />
    <feComposite in="lineFill" in2="linesIn" operator="in" result="lines" />
    <feColorMatrix in="SourceGraphic" type="matrix" :values="fine ? '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.09 0.09 0.09 0 0.05' : '0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.22 0.22 0.22 0 0.02'" result="bodyA" />
    <feComposite in="bodyA" in2="SourceAlpha" operator="in" result="bodyIn" />
    <feFlood class="f-body" result="bodyFill" />
    <feComposite in="bodyFill" in2="bodyIn" operator="in" result="body" />
    <feMorphology in="SourceAlpha" operator="dilate" radius="0.9" result="grown" />
    <feComposite in="grown" in2="SourceAlpha" operator="out" result="rim" />
    <feComposite in="lineFill" in2="rim" operator="in" result="edge" />
    <template v-if="fine">
      <feGaussianBlur in="edge" stdDeviation="2.4" result="soft" />
      <feColorMatrix in="soft" type="matrix" :values="`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 ${glow ?? 1.15} 0`" result="light" />
    </template>
    <template v-if="solid"><feFlood class="f-hull" result="hullFill" /><feComposite in="hullFill" in2="SourceAlpha" operator="in" result="hull" /></template>
    <feMerge><feMergeNode v-if="fine" in="light" /><feMergeNode v-if="solid" in="hull" /><feMergeNode in="body" /><feMergeNode in="lines" /><feMergeNode in="edge" /></feMerge>
  </filter>
</template>

<style scoped>
/* `solid`: nothing shines through the hull */
.f-hull { flood-color: var(--tl-bg, var(--th-bg, #0b0b12)); }
.f-body { flood-color: var(--holo, var(--tl-acc, #8484fc)); }
.f-line { flood-color: var(--holo-hi, color-mix(in srgb, var(--tl-acc, #8484fc) 45%, #fff)); }
</style>
