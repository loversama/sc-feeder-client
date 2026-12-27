<script setup lang="ts">
/** A result's picture in its box; the kind's icon when there is none, initials for players and orgs. */
import { computed, ref, watch } from 'vue';
import { Activity, Bot, ClipboardList, Crosshair, Gem, MapPin, Package, Rocket, ScrollText, Shield, Swords, User, Users } from 'lucide-vue-next';
import type { SearchKind, SearchResult } from '../../shared/search/searchCore';

const props = defineProps<{ result: SearchResult; size?: number }>();
/** The icons KIND_ICON names for the website. */
const ICON = {
  ship: Rocket, location: MapPin, weapon: Swords, 'ship-weapon': Crosshair, material: Gem, armour: Shield, npc: Bot,
  item: Package, blueprint: ScrollText, mission: ClipboardList, player: User, org: Users, event: Activity,
} satisfies Record<SearchKind, unknown>;
const broken = ref(false);
watch(() => props.result.picture?.url, () => (broken.value = false));
const src = computed(() => (!broken.value && props.result.picture?.url.startsWith('https://') ? props.result.picture.url : ''));
const person = computed(() => props.result.kind === 'player' || props.result.kind === 'org');
const initials = computed(() => props.result.name.replace(/[^\p{L}\p{N} _]/gu, '').split(/[ _]+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase());
</script>

<template>
  <span class="th" :class="[result.picture?.fit, { person, holo: result.kind === 'ship' }]">
    <img v-if="src" :src="src" alt="" @error="broken = true" />
    <b v-else-if="person && initials">{{ initials }}</b>
    <component :is="ICON[result.kind]" v-else :size="size ?? 18" aria-hidden="true" />
  </span>
</template>

<style scoped>
.th { flex: none; display: grid; place-items: center; width: 52px; height: 34px; overflow: hidden; background: radial-gradient(ellipse at 50% 50%, color-mix(in srgb, var(--th-acc, rgb(99, 99, 247)) 30%, transparent), transparent 75%), var(--th-panel, #0d0d12); border: 1px solid var(--th-line-soft, rgba(255, 255, 255, 0.06)); color: var(--th-acc, #8484fc); }
img { width: 100%; height: 100%; object-fit: contain; }
.cover img, .face img { object-fit: cover; }
.holo img { filter: url(#search-holo); }
.person { width: 34px; margin: 0 9px; }
b { font-size: 12px; color: var(--th-acc-hi, #c7c7ff); }
</style>
