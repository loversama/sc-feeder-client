<script setup lang="ts">
/**
 * Live people of your org or party, as cards: where they are, their ship and their vitals.
 * An org mate's card opens their telemetry. Asked for only while this is on screen.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TlPanel from './TlPanel.vue';
import { useTelemetry } from '../useTelemetry';
import { IC } from '../../../shared/telemetry/live-model';
import { rosterMessage, type Roster, type RosterKind, type RosterPerson } from '../../../shared/telemetry/roster-types';

const props = defineProps<{ kind: RosterKind }>();
const { looking, openPerson } = useTelemetry();
const api = window.voidlogTelemetry;
const roster = ref<Roster | null>(null);

const ORG_KEY = 'telemetry.org';
const tag = ref(localStorage.getItem(ORG_KEY) ?? '');
const ask = () => api?.roster?.(looking.value ? props.kind : null, props.kind === 'org' ? tag.value : '');
let off: (() => void) | undefined;
onMounted(() => {
  off = api?.onRoster?.((r) => r.kind === props.kind && (roster.value = r));
  watch(looking, ask, { immediate: true });
});
onBeforeUnmount(() => {
  off?.();
  api?.roster?.(null, '');
});
const pick = (t: string) => {
  tag.value = t;
  localStorage.setItem(ORG_KEY, t);
  roster.value = null;
  ask();
};

const orgs = computed(() => roster.value?.orgs ?? []);
// The picker stays while another org loads.
const lastOrgs = ref<{ tag: string; name: string }[]>([]);
watch(orgs, (o) => o.length && (lastOrgs.value = o));
const choices = computed(() => (props.kind === 'org' && roster.value?.status !== 'signed-out' ? lastOrgs.value : []));
const current = computed(() => roster.value?.tag || (choices.value.some((o) => o.tag === tag.value) ? tag.value : ''));

const message = computed(() => rosterMessage(roster.value, props.kind));
const people = computed(() => (message.value ? [] : (roster.value?.people ?? [])));
const live = computed(() => people.value.filter((p) => p.live).length);
const title = computed(() => (props.kind === 'org' ? 'Org' : 'Party'));
const panelTag = computed(() => (people.value.length ? `${roster.value?.title ? `${roster.value.title} · ` : ''}${live.value} live` : roster.value?.title || ''));

const where = (p: RosterPerson) => {
  if (!p.live) return 'Not live, or not sharing';
  if (p.condition !== 'ok') return p.condition === 'dead' ? 'Dead' : 'Downed';
  if (p.ship) return p.role ? `${p.role} · ${p.ship}` : p.ship;
  return p.status === 'Unknown' ? 'Online' : p.status;
};
const bars = (p: RosterPerson) => [
  { k: 'Health', v: p.health },
  { k: 'Oxygen', v: p.oxygen },
  ...(p.ship ? [{ k: 'Hull', v: p.hull }, { k: 'Shields', v: p.shields }] : []),
];
const level = (v: number | null) => (v === null ? '' : v < 25 ? 'bad' : v < 50 ? 'warn' : '');
const open = (p: RosterPerson) => p.canOpen && openPerson({ userId: p.id, username: p.name, org: roster.value!.tag, ship: p.ship, receivedAt: '' });
</script>

<template>
  <TlPanel :title="title" :tag="panelTag">
    <div class="ro" :data-test="`roster-${kind}`">
      <div v-if="choices.length > 1" class="orgs" role="group" aria-label="Org">
        <button v-for="o in choices" :key="o.tag" type="button" :class="{ on: o.tag === current }" :aria-pressed="o.tag === current" :title="o.name" @click="pick(o.tag)">{{ o.tag }}</button>
      </div>
      <p v-if="message" class="tl-empty msg" role="status" data-test="roster-empty">{{ message }}</p>
      <template v-else>
        <p v-if="roster?.stale" class="old" role="status">Connection trouble: this list may be out of date.</p>
        <div class="cards">
          <component
            :is="p.canOpen ? 'button' : 'div'" v-for="p in people" :key="p.id" :type="p.canOpen ? 'button' : undefined"
            class="card" :class="[p.condition, { away: !p.live, open: p.canOpen }]" :title="p.canOpen ? `Open ${p.name}'s telemetry` : undefined"
            data-test="roster-card" @click="open(p)"
          >
            <span class="top">
              <svg class="tl-ic" viewBox="0 0 24 24"><path :d="p.condition === 'dead' ? IC.skull : p.condition === 'downed' ? IC.alert : p.ship ? IC.ship : IC.user" /></svg>
              <span class="who"><b>{{ p.name }}</b><span>{{ where(p) }}</span></span>
              <span v-if="p.heartRate && p.condition !== 'dead'" class="bpm">{{ p.heartRate }}<small>BPM</small></span>
              <svg v-if="p.canOpen" class="tl-ic go" viewBox="0 0 24 24"><path :d="IC.next" /></svg>
            </span>
            <span v-if="p.live" class="bars">
              <span v-for="b in bars(p)" :key="b.k" class="b"><span>{{ b.k }}</span><span class="tl-bar" :class="level(b.v)"><i :style="{ transform: `scaleX(${(b.v ?? 0) / 100})` }" /></span><em>{{ b.v === null ? '—' : `${b.v}%` }}</em></span>
            </span>
            <span v-if="p.signal !== 'ok'" class="sig">{{ p.signal === 'lost' ? 'Signal lost' : 'Weak signal' }}</span>
          </component>
        </div>
      </template>
    </div>
  </TlPanel>
</template>

<style scoped>
.ro { height: 100%; min-height: 0; display: flex; flex-direction: column; gap: 10px; }
.msg { max-width: 44ch !important; font-size: 13.5px !important; }
.orgs { flex: none; display: flex; flex-wrap: wrap; gap: 4px; }
.orgs button { padding: 5px 12px; font-size: 12px; font-weight: 700; color: var(--tl-dim); background: var(--tl-raise); }
.orgs button:hover { color: var(--tl-strong); }
.orgs button.on { color: var(--tl-on-acc); background: var(--tl-acc); }
.old { flex: none; font-size: 12px; color: var(--tl-warn); }
.cards { flex: 1; min-height: 0; overflow: hidden auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(270px, 100%), 1fr)); align-content: start; gap: 8px; }
.card { display: flex !important; flex-direction: column; gap: 10px; min-width: 0; padding: 12px !important; text-align: left; background: var(--tl-raise) !important; border: 1px solid var(--tl-line) !important; }
.card.open:hover { border-color: var(--tl-acc) !important; }
.card.away { opacity: 0.6; }
.card.downed { border-color: var(--tl-warn) !important; }
.card.dead { border-color: var(--tl-bad) !important; }
.top { display: flex; align-items: center; gap: 10px; min-width: 0; }
.top > .tl-ic { color: var(--tl-acc-hi); }
.top > .go { width: 14px; height: 14px; color: var(--tl-faint); }
.downed .top > .tl-ic:first-child, .downed .who span { color: var(--tl-warn); }
.dead .top > .tl-ic:first-child, .dead .who span { color: var(--tl-bad); }
.who { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.who b, .who span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.who b { font-size: 14px; color: var(--tl-strong); }
.who span { font-size: 12px; color: var(--tl-dim); }
.bpm { flex: none; font-size: 16px; font-weight: 700; color: var(--tl-strong); }
.bpm small { margin-left: 3px; font-size: 10px; font-weight: 600; color: var(--tl-faint); }
.bars { display: grid; gap: 5px; }
.b { display: grid; grid-template-columns: 52px minmax(0, 1fr) 38px; align-items: center; gap: 8px; font-size: 11.5px; color: var(--tl-dim); }
.b em { font-style: normal; text-align: right; color: var(--tl-text); }
.sig { font-size: 11.5px; color: var(--tl-warn); }
</style>
