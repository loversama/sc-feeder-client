<script setup lang="ts">
/**
 * One setting inside a SettingsCard: label and help text on the left, the control on the right.
 * `stack` puts a wide control (a list, a long path) under the text instead. In a narrow card every row
 * stacks by itself.
 */
defineProps<{ label?: string; help?: string; stack?: boolean }>();
</script>

<template>
  <div class="s-row" :class="{ 'is-stacked': stack }">
    <div v-if="label || help || $slots.label || $slots.help" class="s-row__text">
      <div v-if="label || $slots.label" class="s-row__label"><slot name="label">{{ label }}</slot></div>
      <p v-if="help || $slots.help" class="s-row__help"><slot name="help">{{ help }}</slot></p>
    </div>
    <div v-if="$slots.default" class="s-row__control"><slot /></div>
  </div>
</template>
