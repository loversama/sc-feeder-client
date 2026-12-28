<script setup lang="ts">
/** One small event: a single quiet line. Narrow windows shorten the context first, then the text, never amount or time. */
import type { Component } from 'vue';
import {
  ShoppingCart, MapPin, ShieldCheck, Landmark, Zap, ClipboardList, Target, UsersRound, Volume2, Warehouse, BedDouble,
  HeartCrack, Shirt, Skull, Gift, TriangleAlert, Siren, Link, Activity, ChevronDown,
} from 'lucide-vue-next';
import LinkedText from './LinkedText.vue';
import type { FeedKind, PlaceRef, RowTone } from '../../../shared/feed-view';
import type { NameRef } from '../../../shared/wiki-names';

defineProps<{ kind: FeedKind; title: string; detail?: string; amount?: string; tone?: RowTone; places?: PlaceRef[]; names?: NameRef[]; note?: string; time: string; count?: number; open?: boolean; nested?: boolean }>();

const ICONS: Record<FeedKind, Component> = {
  purchase: ShoppingCart, place: MapPin, zone: ShieldCheck, jurisdiction: Landmark, quantum: Zap, contract: ClipboardList, objective: Target,
  party: UsersRound, voice: Volume2, death: Skull, hangar: Warehouse, medical: BedDouble, downed: HeartCrack, loadout: Shirt, reward: Gift, status: TriangleAlert,
  rescue: Siren, session: Link, activity: Activity,
};
</script>

<template>
  <div class="row" :class="[`k-${kind}`, `t-${tone ?? 'neutral'}`, { nested }]" :title="[title, note, detail, amount].filter(Boolean).join(' · ')">
    <component :is="ICONS[kind]" :size="13" class="icon" aria-hidden="true" />
    <span class="text"><span class="title"><LinkedText :text="title" :places="places" :names="names" /></span><span v-if="note" class="note">{{ note }}</span><span v-if="detail" class="detail"><LinkedText :text="detail" :places="places" :names="names" /></span></span>
    <span v-if="count" class="count" :class="{ open }">{{ count }}<ChevronDown :size="11" aria-hidden="true" /></span>
    <span v-if="amount" class="amount">{{ amount }}</span>
    <span class="time">{{ time }}</span>
  </div>
</template>

<style scoped>
.row { --c: #7d858f; display: flex; align-items: center; gap: 8px; padding: 4px 12px 4px 10px; border-left: 2px solid color-mix(in srgb, var(--c) 70%, transparent); min-width: 0; font-size: 12px; line-height: 1.5; }
.icon { flex: none; color: var(--c); opacity: .85; }
.text { flex: 1; min-width: 0; display: flex; gap: 8px; overflow: hidden; }
.title, .note, .detail { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.title { color: var(--th-text, #b9bec5); flex: 0 1 auto; min-width: 0; }
.detail { color: var(--th-faint, #868d96); flex: 1 50 0; min-width: 0; }
/* gives way before the name does */
.note { color: var(--th-faint, #868d96); font-size: 10.5px; flex: 0 100 auto; min-width: 0; align-self: center; }
.amount { flex: none; color: #c9a545; font-variant-numeric: tabular-nums; }
.t-good .amount { color: #6fd39a; }
.time { flex: none; color: var(--th-faint, #7d848c); font-size: 11px; font-variant-numeric: tabular-nums; }
.count { flex: none; display: inline-flex; align-items: center; gap: 1px; color: var(--th-dim, #a9afb7); font-size: 10.5px; line-height: 1.5; padding: 0 3px 0 6px; border-radius: 999px; background: var(--th-raise, #303030); }
.count svg { transition: transform .15s; }
.count.open svg { transform: rotate(180deg); }
.nested { padding-left: 26px; border-left-color: color-mix(in srgb, var(--c) 35%, transparent); background: var(--th-panel, #1d1d1d); }

.k-purchase, .k-reward { --c: #c9a545; }
.k-place { --c: #a97cc4; }
.k-quantum { --c: #4d97c9; }
.k-contract { --c: #7287e0; }
.k-objective, .k-medical { --c: #4cae76; }
.k-party { --c: #2ba38f; }
.k-hangar { --c: #6996b3; }
.k-status { --c: #d08a42; }
.k-downed, .k-rescue { --c: #dd6a5c; }
.k-contract.t-good { --c: #4cae76; }
.t-bad:not(.k-status) { --c: #dd6a5c; }
</style>
