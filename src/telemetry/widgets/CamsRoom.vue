<script setup lang="ts">
/**
 * One account's wall: which party or org is shown, what to say when there is nobody, and your own camera. The Cams tab
 * offers everything; the Org tab its orgs (All of them together first), the Party tab the party.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import CamsWall from '../cams/CamsWall.vue';
import { useAppWallHost } from '../cams/app-host';
import { provideWallClock } from '../cams/rules/clock';
import type { Source } from '../cams/rules/feed';
import { useCamsWall } from '../cams/useCamsWall';
import type { SelfCam } from '../../../shared/telemetry/bodycam-types';

const props = defineProps<{ api: NonNullable<NonNullable<Window['voidlogTelemetry']>['wall']>; only?: 'org' | 'party' }>();

const PARTY = 'party';
/** Every org together. */
const ALL = 'all';
// The Org tab keeps its own choice.
const ROOM_KEY = props.only === 'org' ? 'telemetry.org.room' : 'telemetry.cams.room';
const EFFECT_KEY = 'voidlog.bodycams.effect';

const orgs = ref<string[]>([]);
const tab = ref('');
/** Nothing chosen yet: without a party the first org is shown. */
let open = false;
const tabs = computed(() => {
  if (props.only === 'party') return [];
  const all = orgs.value.length > 1 ? [{ key: ALL, label: props.only ? 'All' : 'All orgs' }] : [];
  return [...(props.only ? [] : [{ key: PARTY, label: 'Party' }]), ...all, ...orgs.value.map((o) => ({ key: `org:${o}`, label: o }))];
});
const source = computed<Source | Source[] | null>(() => {
  if (tab.value === PARTY) return { kind: 'party' };
  if (tab.value === ALL) return orgs.value.map((tag): Source => ({ kind: 'org', tag }));
  return tab.value ? { kind: 'org', tag: tab.value.slice(4) } : null;
});
const host = useAppWallHost(props.api);
const { status, tiles, cams, trips, doing, detail, offered, live, show } = useCamsWall(source, provideWallClock(), host);

const signedOut = ref(false);
/** The list of your orgs has arrived. */
const asked = ref(false);
const offline = ref(false);
const empty = computed(() => {
  if (signedOut.value) return 'Sign in to see your party and your org mates here.';
  if (offline.value) return 'No connection to VOIDLOG.GG. The wall shows again once it is back.';
  if (props.only === 'org' && asked.value && !orgs.value.length) return 'You are in no org here. Verify your org on voidlog.gg and it opens here.';
  if (status.value === 'connecting') return 'Connecting';
  if (tab.value === PARTY) return status.value === 'none' ? 'You are not in a party. Join one in the game and it opens here.' : 'Party members appear while they play with the app running.';
  return status.value === 'denied' ? 'Only verified members can open this org.' : 'Nobody here right now. Members appear while they play and share live telemetry with this org.';
});

function choose(key: string) {
  open = false;
  tab.value = key;
  localStorage.setItem(ROOM_KEY, key);
}
watch(status, (now) => {
  if (!open || now === 'connecting') return;
  open = false;
  if (now === 'none' && orgs.value.length) tab.value = `org:${orgs.value[0]}`;
});

const effect = ref<boolean | undefined>(localStorage.getItem(EFFECT_KEY) === null ? undefined : localStorage.getItem(EFFECT_KEY) === 'on');
function keepEffect(on: boolean) {
  effect.value = on;
  localStorage.setItem(EFFECT_KEY, on ? 'on' : 'off');
}

const own = ref<SelfCam | null>(null);
const selfText = computed(() => {
  const s = own.value;
  if (!s) return '';
  if (s.live) return `You: LIVE, ${Math.max(1, s.viewers)} watching`;
  if (s.sharing) return 'You: sharing stills';
  return s.stoppedOnWebsite ? 'You: stopped on voidlog.gg' : 'You: not sharing';
});
const askSelf = async () => void (own.value = await props.api.self());
let tick: ReturnType<typeof setInterval> | undefined;

onMounted(async () => {
  void askSelf();
  tick = setInterval(askSelf, 5000);
  await askOrgs();
});
let again: ReturnType<typeof setTimeout> | undefined;
let gone = false;
/** Your orgs are the tabs. Without an answer it is asked again. */
async function askOrgs() {
  const r = await props.api.get('/overlay/my-orgs');
  if (gone) return;
  signedOut.value = r?.status === 401;
  offline.value = !r || r.status >= 500;
  if (offline.value) return void (again = setTimeout(askOrgs, 10_000));
  const listed: unknown[] = Array.isArray(r!.body?.orgs) ? r!.body.orgs : [];
  orgs.value = [...new Set(listed.map((o: any) => String(o?.tag ?? '').toUpperCase()).filter(Boolean))];
  asked.value = true;
  if (props.only === 'party') return void (tab.value = PARTY);
  const kept = localStorage.getItem(ROOM_KEY) ?? '';
  if (tabs.value.some((t) => t.key === kept)) tab.value = kept;
  else if (props.only === 'org') tab.value = tabs.value[0]?.key ?? '';
  else {
    open = true;
    tab.value = PARTY;
  }
}
onBeforeUnmount(() => {
  gone = true;
  clearTimeout(again);
  clearInterval(tick);
});
</script>

<template>
  <CamsWall :tiles="tiles" :cams="cams" :trips="trips" :doing="doing" :detail="detail" :offered="offered" :live="live" :tabs="tabs" :tab="tab" :effect="effect" :self="selfText" :self-live="own?.live ?? false" @tab="choose" @live="live = $event" @show="show" @effect="keepEffect">
    <p class="tl-empty">{{ empty }}</p>
  </CamsWall>
</template>
