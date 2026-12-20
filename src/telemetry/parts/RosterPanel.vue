<script setup lang="ts">
/**
 * Live people of your orgs or party. A ship is the overlay's little ship panel with its crew under it, pilot first;
 * everybody else is a card. In more than one org the first choice is All.
 * An org mate's card opens their telemetry. Asked for only while this is on screen.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import TlPanel from './TlPanel.vue';
import ShipHead from '../../components/party-overlay/ShipHead.vue';
import { useTelemetry } from '../useTelemetry';
import { IC } from '../../../shared/telemetry/live-model';
import { rosterMessage, rosterRows, type Roster, type RosterKind, type RosterPerson } from '../../../shared/telemetry/roster-types';

const props = defineProps<{ kind: RosterKind }>();
const { looking, openPerson } = useTelemetry();
const api = window.voidlogTelemetry;
const roster = ref<Roster | null>(null);

/** '' = all orgs. Not the key 0.3.28 used: a choice made before there was an All does not hide it. */
const ORG_KEY = 'telemetry.orgShown';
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
/** What is on screen: the app's answer once it is there, else what was asked for. */
const current = computed(() => (roster.value && roster.value.status !== 'loading' ? roster.value.tag : choices.value.some((o) => o.tag === tag.value) ? tag.value : ''));

const message = computed(() => rosterMessage(roster.value, props.kind));
const people = computed(() => (message.value ? [] : (roster.value?.people ?? [])));
const rows = computed(() => (message.value || !roster.value ? [] : rosterRows(roster.value)));
const ships = computed(() => rows.value.flatMap((r) => (r.ship ? [r] : [])));
const others = computed(() => rows.value.flatMap((r) => (r.ship ? [] : [r.person])));
const live = computed(() => people.value.filter((p) => p.live && !p.self).length);
const missing = computed(() => roster.value?.missing ?? []);
/** Which org somebody is from: only said when several are shown together. */
const tagsOf = (p: RosterPerson) => (roster.value?.all ? p.orgs : []);
const title = computed(() => (props.kind === 'org' ? 'Org' : 'Party'));
const panelTag = computed(() => (people.value.length ? `${roster.value?.title ? `${roster.value.title} · ` : ''}${live.value} live` : roster.value?.title || ''));

const where = (p: RosterPerson) => {
  if (!p.live) return 'Not live, or not sharing';
  if (p.condition !== 'ok') return p.condition === 'dead' ? 'Dead' : 'Downed';
  if (p.ship) return p.role ? `${p.role} · ${p.ship}` : p.ship;
  return p.status === 'Unknown' ? 'Online' : p.status;
};
const seat = (p: RosterPerson) => (p.condition === 'dead' ? 'Dead' : p.condition === 'downed' ? 'Downed' : p.role || 'Aboard');
const bars = (p: RosterPerson) => [
  // The game stops sending health while somebody is down: unknown, not 0%.
  { k: 'Health', v: p.condition === 'downed' && !p.health ? null : p.health },
  { k: 'Oxygen', v: p.oxygen },
];
const signal = (p: RosterPerson) => (p.signal === 'lost' ? 'Signal lost' : p.signal === 'warn' ? 'Weak signal' : '');
const level = (v: number | null) => (v === null ? '' : v < 25 ? 'bad' : v < 50 ? 'warn' : '');
const open = (p: RosterPerson) => p.canOpen && openPerson({ userId: p.id, username: p.name, org: p.via, ship: p.ship, receivedAt: '' });
</script>

<template>
  <TlPanel :title="title" :tag="panelTag">
    <div class="ro" :data-test="`roster-${kind}`">
      <div v-if="choices.length > 1" class="orgs" role="group" aria-label="Org">
        <button type="button" :class="{ on: !current }" :aria-pressed="!current" title="Everybody from all your orgs" data-test="org-all" @click="pick('')">All</button>
        <button v-for="o in choices" :key="o.tag" type="button" :class="{ on: o.tag === current }" :aria-pressed="o.tag === current" :title="o.name" @click="pick(o.tag)">{{ o.tag }}</button>
      </div>
      <p v-if="missing.length" class="old" role="status" data-test="roster-missing">No answer from {{ missing.join(', ') }} just now: people from there may be missing or out of date.</p>
      <p v-if="message" class="tl-empty msg" role="status" data-test="roster-empty">{{ message }}</p>
      <template v-else>
        <p v-if="roster?.stale" class="old" role="status">Connection trouble: this list may be out of date.</p>
        <div class="list">
          <div v-if="ships.length" class="cards">
            <section v-for="r in ships" :key="r.key" class="ship" data-test="roster-ship">
              <ShipHead :ship="r.ship" :crew="r.crew.length" />
              <component
                :is="p.canOpen ? 'button' : 'div'" v-for="p in r.crew" :key="p.id" :type="p.canOpen ? 'button' : undefined"
                class="crew" :class="[p.condition, { open: p.canOpen }]" :title="p.canOpen ? `Open ${p.name}'s telemetry` : undefined"
                data-test="roster-crew" @click="open(p)"
              >
                <span class="line">
                  <b>{{ p.self ? 'You' : p.name }}</b>
                  <span class="seat">{{ seat(p) }}</span>
                  <span v-if="signal(p)" class="sig">{{ signal(p) }}</span>
                  <span v-for="t in tagsOf(p)" :key="t" class="org">{{ t }}</span>
                </span>
                <span class="two">
                  <span v-for="b in bars(p)" :key="b.k" class="b"><span>{{ b.k }}</span><span class="tl-bar" :class="level(b.v)"><i :style="{ transform: `scaleX(${(b.v ?? 0) / 100})` }" /></span><em>{{ b.v === null ? '—' : `${b.v}%` }}</em></span>
                </span>
              </component>
            </section>
          </div>
          <div v-if="others.length" class="cards">
            <component
              :is="p.canOpen ? 'button' : 'div'" v-for="p in others" :key="p.id" :type="p.canOpen ? 'button' : undefined"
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
              <span v-if="signal(p) || tagsOf(p).length" class="foot"><span v-if="signal(p)" class="sig">{{ signal(p) }}</span><span v-for="t in tagsOf(p)" :key="t" class="org">{{ t }}</span></span>
            </component>
          </div>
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
.list { flex: 1; min-height: 0; overflow: hidden auto; display: flex; flex-direction: column; gap: 8px; }
.cards { flex: none; display: grid; grid-template-columns: repeat(auto-fill, minmax(min(310px, 100%), 1fr)); align-items: start; gap: 8px; }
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
.sig { font-size: 11.5px; color: var(--tl-warn); white-space: nowrap; }
.foot { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; }
.org { padding: 1px 5px; font-size: 10px; font-weight: 700; letter-spacing: 0.04em; color: var(--tl-dim); background: var(--tl-track); white-space: nowrap; }
.ship { --sh-text: var(--tl-text); --sh-dim: var(--tl-dim); --sh-faint: var(--tl-faint); --sh-bad: var(--tl-bad); min-width: 0; background: var(--tl-raise); border: 1px solid var(--tl-line); }
.crew { display: flex !important; flex-direction: column; gap: 5px; width: 100%; min-width: 0; padding: 7px 12px 9px !important; text-align: left; border-top: 1px solid var(--tl-line-soft) !important; border-left: 2px solid transparent !important; }
.crew.open:hover { background: var(--tl-track); border-left-color: var(--tl-acc) !important; }
.crew.downed { border-left-color: var(--tl-warn) !important; }
.crew.downed .seat { color: var(--tl-warn); }
.line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 7px; min-width: 0; }
.line b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; color: var(--tl-strong); }
.line .seat { margin-right: auto; font-size: 12px; color: var(--tl-dim); }
.two { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.two .b { grid-template-columns: auto minmax(0, 1fr) 34px; gap: 6px; }
/* Too short for ten segments. */
.two .tl-bar { height: 5px; -webkit-mask-image: none; mask-image: none; }
.crew.open:focus-visible, .card.open:focus-visible, .orgs button:focus-visible { outline: 2px solid var(--tl-acc-hi) !important; outline-offset: -2px; }
</style>
