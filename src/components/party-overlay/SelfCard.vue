<script setup lang="ts">
/** Yourself, on the telemetry overlay: the same ship dial and row as on the party overlay, with the same motion. */
import { computed } from 'vue';
import type { EffectsMode, Subject } from '../../../shared/overlay/overlay-effects';
import type { OwnNow } from '../../../shared/overlay/overlay-own';
import type { OverlayMember, OverlayShip } from '../../../shared/overlay/overlay-resolve';
import { useMissiles } from './useMissiles';
import type { MissileLamp } from '../../../shared/telemetry/missile';
import MemberRow from './MemberRow.vue';
import ShipHead from './ShipHead.vue';
import { personSubject, shipSubject } from './subjects';
import { useOverlayFx } from './useOverlayFx';

const props = defineProps<{ own: OwnNow; effects: EffectsMode }>();

const me = computed<OverlayMember>(() => ({ userId: 'me', name: 'You', status: props.own.status, health: props.own.health, o2: props.own.o2, shipKey: props.own.ship ? 'mine' : null }));
const ship = computed<OverlayShip | null>(() => (props.own.ship ? { ...props.own.ship, key: 'mine', name: props.own.ship.className } : null));
// another ship is another subject: its first values trigger nothing
const key = computed(() => `ship:${ship.value?.className}`);
const subjects = computed<Subject[]>(() => [...(ship.value ? [shipSubject(key.value, ship.value, props.own)] : []), personSubject('me', me.value)]);
const { fx, now, calm } = useOverlayFx(() => subjects.value, () => props.effects);
const missiles = useMissiles((): Record<string, MissileLamp> => (props.own.ship ? { me: props.own.missile ?? null } : {}));
</script>

<template>
  <div class="self-card" data-test="self-card">
    <div v-if="ship" class="ship">
      <ShipHead :ship="ship" :crew="1" :fx="fx[key]" :calm="calm" :now="now" own />
      <MemberRow :member="me" :fx="fx.me" :calm="calm" :missile="!!missiles.me" self nested />
    </div>
    <MemberRow v-else :member="me" :fx="fx.me" :calm="calm" :missile="!!missiles.me" self />
    <div v-if="own.quietS" class="quiet" data-test="self-quiet">Last seen {{ own.quietS }}s ago</div>
  </div>
</template>

<style scoped>
.self-card { width: 300px; flex: none; margin-bottom: 6px; font-family: 'Inter', 'Segoe UI', system-ui, sans-serif; font-size: 13px; line-height: normal; font-variant-numeric: tabular-nums; color: #ececf1; text-shadow: none; }
.quiet { padding: 2px 8px; font-size: 11px; color: #9a9aa6; background: rgba(11, 11, 14, 0.9); }
.ship { padding-bottom: 2px; border: 1px solid rgba(255, 255, 255, 0.1); background: rgba(11, 11, 14, 0.9); }
</style>
