<script setup lang="ts">
/** One account's wall: which party or org is shown, what to say when there is nobody, and your own camera. */
import { PLACES } from '../cams/place';
import { computed, onBeforeUnmount, onMounted, ref, watch, provide } from 'vue';
import CamsWall from '../cams/CamsWall.vue';
import { useAppWallHost } from '../cams/app-host';
import { provideWallClock } from '../cams/rules/clock';
import type { Source } from '../cams/rules/feed';
import { useCamsWall } from '../cams/useCamsWall';
import { withOwnGear } from '../cams/rules/tiles';
import { useTelemetry } from '../useTelemetry';
import { liveGear } from '../../../shared/telemetry/live-gear';
import type { LiveKit } from '../../../electron/modules/kit-store';
import type { SelfCam } from '../../../shared/telemetry/bodycam-types';

const props = defineProps<{ api: NonNullable<NonNullable<Window['voidlogTelemetry']>['wall']> }>();

const PARTY = 'party';
/** Every org together. */
const ALL = 'all';
const ROOM_KEY = 'telemetry.cams.room';
const EFFECT_KEY = 'voidlog.bodycams.effect';

const orgs = ref<string[]>([]);
const tab = ref('');
/** Nothing chosen yet: without a party the first org is shown. */
let open = false;
const tabs = computed(() => {
  const all = orgs.value.length > 1 ? [{ key: ALL, label: 'All orgs' }] : [];
  return [{ key: PARTY, label: 'Party' }, ...all, ...orgs.value.map((o) => ({ key: `org:${o}`, label: o }))];
});
const source = computed<Source | Source[] | null>(() => {
  if (tab.value === PARTY) return { kind: 'party' };
  if (tab.value === ALL) return orgs.value.map((tag): Source => ({ kind: 'org', tag }));
  return tab.value ? { kind: 'org', tag: tab.value.slice(4) } : null;
});
const host = useAppWallHost(props.api);
const { status, tiles, cams, place: places, trips, speeds, doing, notes, detail, offered, live, show } = useCamsWall(source, provideWallClock(), host);
provide(PLACES, places);

/** Your own gear as this PC knows it (nobody else is opened while the wall is on screen). */
const { kit } = useTelemetry();
const ownGear = computed(() => (kit.value ? liveGear({ ...(kit.value as LiveKit), injuries: (kit.value as LiveKit).injuries ?? {} }) : undefined));
const shown = computed(() => withOwnGear(tiles.value, host.selfId(), ownGear.value));

const signedOut = ref(false);
const offline = ref(false);
const empty = computed(() => {
  if (signedOut.value) return 'Sign in to see your party and your org mates here.';
  if (offline.value) return 'No connection to VOIDLOG.GG. The wall shows again once it is back.';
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
  const kept = localStorage.getItem(ROOM_KEY) ?? '';
  if (tabs.value.some((t) => t.key === kept)) tab.value = kept;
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
  <CamsWall :tiles="shown" :cams="cams" :trips="trips" :speeds="speeds" :doing="doing" :notes="notes" :detail="detail" :offered="offered" :live="live" :tabs="tabs" :tab="tab" :effect="effect" :self="selfText" :self-live="own?.live ?? false" @tab="choose" @live="live = $event" @show="show" @effect="keepEffect">
    <p class="tl-empty">{{ empty }}</p>
  </CamsWall>
</template>
