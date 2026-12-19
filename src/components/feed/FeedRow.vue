<script setup lang="ts">
/** One activity row of the feed: icon, what, one line of context, an amount when money changed hands. */
import type { Component } from 'vue';
import {
  ShoppingCart, MapPin, ShieldCheck, Landmark, Zap, ClipboardList, Target, UsersRound, Volume2, Warehouse, BedDouble,
  HeartCrack, Shirt, Gift, TriangleAlert, Siren, Link, Activity, ChevronDown,
} from 'lucide-vue-next';
import type { FeedKind, RowTone } from '../../../shared/feed-view';

defineProps<{ kind: FeedKind; title: string; detail?: string; amount?: string; tone?: RowTone; time: string; count?: number; open?: boolean; nested?: boolean }>();

const ICONS: Record<FeedKind, Component> = {
  purchase: ShoppingCart, place: MapPin, zone: ShieldCheck, jurisdiction: Landmark, quantum: Zap, contract: ClipboardList, objective: Target,
  party: UsersRound, voice: Volume2, hangar: Warehouse, medical: BedDouble, downed: HeartCrack, loadout: Shirt, reward: Gift, status: TriangleAlert,
  rescue: Siren, session: Link, activity: Activity,
};
</script>

<template>
  <div class="row" :class="[`k-${kind}`, `t-${tone ?? 'neutral'}`, { nested }]">
    <span class="icon" aria-hidden="true"><component :is="ICONS[kind]" :size="nested ? 12 : 15" /></span>
    <span class="text">
      <span class="title" :title="title">{{ title }}</span>
      <span v-if="detail" class="detail" :title="detail">{{ detail }}</span>
    </span>
    <span class="side">
      <span v-if="amount" class="amount">{{ amount }}</span>
      <span class="time">{{ time }}</span>
    </span>
    <span v-if="count" class="count" :class="{ open }">{{ count }}<ChevronDown :size="12" aria-hidden="true" /></span>
  </div>
</template>

<style scoped>
.row {
  --c: #8b949e;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 12px 7px 10px;
  border-left: 3px solid var(--c);
  min-width: 0;
}
.icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: 6px;
  color: var(--c);
  background: color-mix(in srgb, var(--c) 14%, transparent);
}
.text { flex: 1; min-width: 0; display: flex; flex-direction: column; line-height: 1.35; }
.title { color: #e5e7eb; font-size: 13px; font-weight: 500; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.detail { color: #9aa0a8; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.side { flex: none; display: flex; flex-direction: column; align-items: flex-end; line-height: 1.35; font-variant-numeric: tabular-nums; }
.amount { color: #f0c75e; font-size: 13px; font-weight: 600; }
.time { color: #858b93; font-size: 11px; }
.count { flex: none; display: inline-flex; align-items: center; gap: 2px; color: #c4c9d0; font-size: 11px; padding: 1px 4px 1px 7px; border-radius: 999px; background: #333; }
.count svg { transition: transform .15s; }
.count.open svg { transform: rotate(180deg); }

.nested { padding: 4px 12px 4px 22px; gap: 8px; border-left-color: color-mix(in srgb, var(--c) 45%, transparent); }
.nested .icon { width: 20px; height: 20px; background: none; }
.nested .text { flex-direction: row; gap: 8px; align-items: baseline; }
.nested .title { font-size: 12px; font-weight: 400; }
.nested .detail { font-size: 11px; }

.k-purchase { --c: #d4a72c; }
.k-place { --c: #b07cd0; }
.k-zone, .k-jurisdiction { --c: #7e8ba3; }
.k-quantum { --c: #4aa3df; }
.k-contract { --c: #6f86f7; }
.k-objective { --c: #45c27a; }
.k-party { --c: #1fb39a; }
.k-voice, .k-session, .k-activity, .k-loadout { --c: #808892; }
.k-hangar { --c: #6ca0c0; }
.k-medical { --c: #45c27a; }
.k-reward { --c: #d4a72c; }
.k-status { --c: #e8923a; }
.k-downed, .k-rescue { --c: #ef6a5b; }
.k-contract.t-good { --c: #45c27a; }
.t-bad:not(.k-status) { --c: #ef6a5b; }
</style>
