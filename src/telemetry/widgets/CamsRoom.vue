<script setup lang="ts">
/** One account's wall: which party and orgs are shown, what to say when there is nobody, and your own camera. */
import { PLACES } from '../cams/place';
import { computed, onBeforeUnmount, onMounted, ref, watch, provide } from 'vue';
import CamsWall from '../cams/CamsWall.vue';
import { useAppWallHost } from '../cams/app-host';
import { provideWallClock } from '../cams/rules/clock';
import type { Source } from '../cams/rules/feed';
import { useCamsWall } from '../cams/useCamsWall';
import { effective, marked, pick, saved, sourcesOf } from '../cams/rules/rooms';
import { withOwnGear } from '../cams/rules/tiles';
import { useTelemetry } from '../useTelemetry';
import { liveGear } from '../../../shared/telemetry/live-gear';
import { SELF_BODY } from '../cams/self-body';
import type { LiveKit } from '../../../electron/modules/kit-store';
import type { SelfCam } from '../../../shared/telemetry/bodycam-types';

const props = defineProps<{ api: NonNullable<NonNullable<Window['voidlogTelemetry']>['wall']> }>();

/** The groups picked, as saved; `ROOM_KEY` is what an earlier version kept. */
const PICK_KEY = 'telemetry.cams.groups';
const ROOM_KEY = 'telemetry.cams.room';
const EFFECT_KEY = 'voidlog.bodycams.effect';

const orgs = ref<string[]>([]);
const picked = ref<string[]>([]);
/** The orgs are known: nothing is opened before. */
const known = ref(false);
/** Whether there is a party, once it is known. */
const party = ref<boolean>();
const chosen = computed(() => effective(picked.value, orgs.value, party.value));
/** As text, so that the wall is only opened again when what it shows changes. */
const wanted = computed(() => (known.value ? JSON.stringify(sourcesOf(chosen.value, orgs.value)) : ''));
const source = computed<Source[] | null>(() => (wanted.value ? JSON.parse(wanted.value) : null));
const host = useAppWallHost(props.api);
const { status, tiles, cams, place: places, trips, speeds, doing, notes, detail, offered, live, show, inParty, shownAs } = useCamsWall(source, provideWallClock(), host, true);
watch(inParty, (is) => (party.value = is));
provide(PLACES, places);
const tabs = computed(() => [
  { key: 'all', label: 'All' },
  ...(party.value ? [{ key: 'party', label: 'Party' }] : []),
  ...(orgs.value.length > 1 ? [{ key: 'orgs', label: 'All orgs' }] : []),
  ...orgs.value.map((o) => ({ key: `org:${o}`, label: o })),
]);

/** Your own gear as this PC knows it (nobody else is opened while the wall is on screen). */
const { kit, body } = useTelemetry();
const ownGear = computed(() => (kit.value ? liveGear({ ...(kit.value as LiveKit), injuries: (kit.value as LiveKit).injuries ?? {} }, body.value) : undefined));
provide(SELF_BODY, { id: computed(() => (tiles.value, host.selfId() ? shownAs(host.selfId()!) : null)), body });
const shown = computed(() => {
  const me = host.selfId();
  return withOwnGear(tiles.value, me && shownAs(me), ownGear.value);
});

const signedOut = ref(false);
const offline = ref(false);
const empty = computed(() => {
  if (signedOut.value) return 'Sign in to see your party and your org mates here.';
  if (offline.value) return 'No connection to VOIDLOG.GG. The wall shows again once it is back.';
  if (status.value === 'connecting') return 'Connecting';
  if (chosen.value.length === 1 && chosen.value[0] === 'party') return 'Party members appear while they play with the app running.';
  if (status.value === 'denied') return 'Only verified members can open this org.';
  return orgs.value.length ? 'Nobody here right now. People appear while they play and share with your party or org.' : 'Your party members and org mates appear here while they play with the app running.';
});

function choose(key: string) {
  picked.value = pick(chosen.value, key, orgs.value);
  localStorage.setItem(PICK_KEY, JSON.stringify(picked.value));
}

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
  picked.value = saved(localStorage.getItem(PICK_KEY), localStorage.getItem(ROOM_KEY), orgs.value);
  known.value = true;
}
onBeforeUnmount(() => {
  gone = true;
  clearTimeout(again);
  clearInterval(tick);
});
</script>

<template>
  <CamsWall :tiles="shown" :cams="cams" :trips="trips" :speeds="speeds" :doing="doing" :notes="notes" :detail="detail" :offered="offered" :live="live" :tabs="tabs" :tab="wanted" :on="marked(chosen, orgs)" :effect="effect" :self="selfText" :self-live="own?.live ?? false" @tab="choose" @live="live = $event" @show="show" @effect="keepEffect">
    <p class="tl-empty">{{ empty }}</p>
  </CamsWall>
</template>
