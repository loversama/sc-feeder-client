<script setup lang="ts">
import StoryEntry from '../../src/components/feed/StoryEntry.vue';
import { cases, main } from './stories';

const list = new URLSearchParams(location.search).get('set') === 'cases' ? cases : main;
</script>

<template>
  <div class="feed"><StoryEntry v-for="s in list" :key="s.story.id" :story="s.story" :time="s.time" /></div>
</template>

<style>
body { margin: 0; background: #0b0b0e; }
.feed { display: grid; grid-template-columns: minmax(0, 1fr); gap: 4px; padding: 8px; font-family: Inter, sans-serif; }
</style>
