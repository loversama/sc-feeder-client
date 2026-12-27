<script setup lang="ts">
/**
 * Party page: those in the party without telemetry, as a row of names (rules: shared/overlay/party-names.ts). Also
 * "Playing as X. Not you?", once per name.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { partyNames, waitingToSee, type PartyNames } from '../../../shared/overlay/party-names';
import type { WallApi } from '../cams/app-host';

const props = defineProps<{ api: Pick<WallApi, 'get'> }>();
const emit = defineEmits<{ alone: [boolean] }>();

const SEEN_KEY = 'telemetry.party.playingAs';
const view = ref<PartyNames>({ names: [], more: 0, alone: false, playingAs: null, playingAsOk: true });
const answered = ref<string[]>(JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]'));
const failed = ref(false);
const waiting = ref(false);
const refused = computed(() => (view.value.playingAsOk ? null : view.value.playingAs));
const ask = computed(() => (view.value.playingAsOk && view.value.playingAs && !answered.value.includes(view.value.playingAs.toLowerCase()) ? view.value.playingAs : null));
/** Alone, or refused: "you are not in a party" below would not be true. */
watch(() => view.value.alone || waiting.value || !!refused.value, (v) => emit('alone', v));
const account = ref<string | null>(null);
const prove = () => window.voidlogTelemetry?.sitePage?.('/settings/account');

function done(name: string) {
  answered.value = [...answered.value, name.toLowerCase()].slice(-20);
  localStorage.setItem(SEEN_KEY, JSON.stringify(answered.value));
}
async function notMe(name: string) {
  failed.value = !(await window.voidlogTelemetry?.notMe?.(name));
  if (!failed.value) done(name);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let gone = false;
async function look() {
  const [answer, log, handle] = await Promise.all([
    props.api.get('/telemetry/board/party').catch(() => null),
    window.voidlogTelemetry?.ownParty?.().catch(() => null) ?? null,
    window.voidlogTelemetry?.accountHandle?.().catch(() => null) ?? null,
  ]);
  if (gone) return;
  account.value = handle ?? null;
  view.value = partyNames(answer, log ?? null);
  waiting.value = waitingToSee(answer, log ?? null);
  timer = setTimeout(look, 5000); // as often as the board may be asked
}
onMounted(look);
onBeforeUnmount(() => ((gone = true), clearTimeout(timer)));
</script>

<template>
  <div v-if="ask" class="ask" data-test="party-playing-as">
    <span>Playing as <b>{{ ask }}</b>. Not you?</span>
    <button type="button" data-test="party-not-me" @click="notMe(ask)">Not me</button>
    <button type="button" data-test="party-is-me" @click="done(ask)">It's me</button>
    <em v-if="failed">Could not save that. Try again.</em>
  </div>
  <div v-if="refused" class="ask" role="status" data-test="party-name-refused">
    <span>You're playing as <b>{{ refused }}</b>, but your VOIDLOG account is <b>{{ account ?? 'another name' }}</b>. Verify {{ refused }} on your profile and your party shows up here.</span>
    <button type="button" data-test="party-verify" @click="prove">Verify on voidlog.gg</button>
  </div>
  <p v-if="waiting && !refused" class="alone" role="status" data-test="party-waiting">Waiting until you see each other in game.</p>
  <p v-else-if="view.alone && !refused" class="alone" role="status" data-test="party-alone">You're in a party. Nobody else in it shows up on VOIDLOG yet.</p>
  <ul v-if="view.names.length || view.more" class="names" data-test="party-names" aria-label="In the party without telemetry">
    <li v-for="n in view.names" :key="n">{{ n }}</li>
    <li v-if="view.more" class="more">{{ view.more }} more</li>
  </ul>
</template>

<style scoped>
.ask { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; padding: 6px 12px; background: var(--tl-panel); border: 1px solid var(--tl-line); border-left: 3px solid var(--tl-acc); font-size: 12.5px; }
.ask b { color: #fff; }
.ask button { min-height: 28px; padding: 0 12px; border: 1px solid var(--tl-line); border-radius: 0; background: none; font: inherit; font-weight: 700; color: var(--tl-text); cursor: pointer; }
.ask button:hover { color: #fff; border-color: var(--tl-acc); } .ask button:focus-visible { outline: 2px solid var(--tl-acc-hi); outline-offset: -2px; }
.ask em { font-style: normal; color: var(--tl-warn); }
.alone { flex: none; margin: 4px auto 0; padding: 0 12px; max-width: 70ch; text-align: center; color: var(--tl-dim); }
.names { flex: none; display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; max-height: 66px; overflow: hidden; }
.alone + .names { justify-content: center; }
.names li { padding: 4px 10px; background: var(--tl-panel); border: 1px solid var(--tl-line); font-size: 12px; font-weight: 700; color: var(--tl-dim); white-space: nowrap; }
.names .more { color: var(--tl-faint); }
</style>
