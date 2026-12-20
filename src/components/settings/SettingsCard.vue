<script setup lang="ts">
/**
 * One settings card: a title with an optional control on the right (the card's own switch), a short
 * description, then rows (SettingRow) or free content. Every card in Settings uses it.
 */
import './settings-theme.css';

defineProps<{
  title?: string;
  description?: string;
  /** Anchor for the settings search. */
  anchor?: string;
  tone?: 'success' | 'warning' | 'danger';
}>();
</script>

<template>
  <section class="s-card" :class="tone ? `is-${tone}` : ''" :data-anchor="anchor">
    <header v-if="title || $slots.title || $slots.action" class="s-card__head">
      <div class="s-card__titles">
        <h3 class="s-card__title"><slot name="title">{{ title }}</slot></h3>
        <p v-if="description || $slots.description" class="s-card__desc"><slot name="description">{{ description }}</slot></p>
      </div>
      <div v-if="$slots.action" class="s-card__action"><slot name="action" /></div>
    </header>
    <div v-if="$slots.default" class="s-card__body"><slot /></div>
  </section>
</template>
