<script setup lang="ts">
/**
 * In-game party / org overlay (right side of the screen, click-through).
 * MMO-style list: members with health bars and status; members seated in the same ship are grouped
 * under a mini ship dial (top view + shield ring). Order and expanded/collapsed come from the central
 * layout edited on the website; the only local override is "compact".
 * The party comes first, only while there is one (no "not in a party" card): members with telemetry as below, then
 * those without by name, "N more" for those only the game marks, and "X joined" / "X left" for a few seconds. Whoever
 * is listed there (you too) is not listed again in an org, an org with nobody left has no section, and a ship with
 * party members aboard is drawn once, up there, with its whole crew. Party and org rows are the same rows with the
 * same motion.
 * Orgs: the main org always; another ticked org only while another member of it is online (kept for a
 * short grace after they leave), unless "Show orgs with nobody online" is on. The player is in every shown
 * org (marked as you); another member in several of them is listed once, in the first. Without a live roster a small status card says why.
 */
import { computed, nextTick, onUnmounted, ref, watch } from 'vue';
import { resolveOverlay } from '../../../shared/overlay/overlay-resolve';
import { isCollapsed, overlayCard, planFit, visibleSections, type FitPlan, type OrgSeenMap, type OverlaySectionState } from '../../../shared/overlay/overlay-sections';
import MemberRow from './MemberRow.vue';
import type { PartyOverlayState } from './types';
import PartyWordTag from './PartyWord.vue';
import { drawSections, isGone, type PartyWord, type Place } from '../../../shared/overlay/party-words';
import ShipHead from './ShipHead.vue';
import type { OverlayLive } from '../../../shared/overlay/overlay-own';
import type { Subject } from '../../../shared/overlay/overlay-effects';
import { personSubject, shipSubject } from './subjects';
import { useOverlayFx } from './useOverlayFx';
import { useMissiles } from './useMissiles';
import MissileRing from './MissileRing.vue';

/** `hidden`: the window is not on screen, so nothing runs and what comes next are first values. */
const props = defineProps<{ state: PartyOverlayState; live?: (OverlayLive & { hidden?: boolean }) | null }>();

const rawSections = computed<OverlaySectionState[]>(() => {
  const st = props.state;
  if (st.sections?.length) return st.sections;
  return st.source ? [{ source: st.source, roster: st.roster, layout: st.layout, selfId: st.selfId ?? null }] : [];
});
const view = computed(() => props.state.view ?? null);
const onlineOf = (s: OverlaySectionState) => s.roster?.members.filter((m) => m.status !== 'offline').length ?? 0;
const partySec = computed(() => {
  const v = view.value;
  if (!v) return null;
  const server = props.state.partySection ?? null;
  return {
    // One key whatever the room is called: the party's rows are not drawn anew when the server's answer arrives.
    key: 'party',
    /** As the shared jumps are keyed (party-overlay-trips.ts). */
    tripKey: `party:${server?.source.id ?? 'log'}`,
    party: v,
    source: { scope: 'party' as const, id: server?.source.id ?? 'log', label: '' },
    selfId: v.selfId,
    rows: v.roster ? resolveOverlay(v.roster, server?.layout) : [],
    online: v.size,
    shownOnline: v.size - 1,
  };
});
/** When each org last had another member online (survives pushes and resubscribes: keyed by org). */
let seen: OrgSeenMap = {};
/** Bumped when a grace period runs out, so the section goes without waiting for new data. */
const tick = ref(0);
let graceTimer: ReturnType<typeof setTimeout> | null = null;
/** Who else was online in each org last time (below a party). */
let othersBefore: Record<string, string[]> = {};
const sections = computed(() => {
  void tick.value;
  const party = partySec.value ? [partySec.value] : [];
  if (props.state.status !== 'live' || props.state.orgOn === false) return party;
  const now = Date.now();
  const v = visibleSections(rawSections.value, { showEmpty: !!props.state.showEmptyOrgs, now, seen, party: view.value ? { taken: view.value.taken, others: othersBefore } : undefined });
  seen = v.seen;
  othersBefore = v.others;
  if (graceTimer) clearTimeout(graceTimer);
  graceTimer = v.nextCheckAt === null ? null : setTimeout(() => tick.value++, Math.max(0, v.nextCheckAt - now) + 50);
  return [...party, ...v.sections.map((s) => ({ ...s, party: null, key: `${s.source.scope}:${s.source.id}`, tripKey: `${s.source.scope}:${s.source.id}`, rows: s.roster ? resolveOverlay(s.roster, s.layout) : [] }))];
});
onUnmounted(() => graceTimer && clearTimeout(graceTimer));
/**
 * A section fades in only when nobody in it was on screen a moment ago: people who move into the party, or back to
 * their org, are never dimmed on the way. Decided once, when the section is made.
 */
let drawn = new Set<string>();
let fades = new Map<string, boolean>();
const fading = computed(() => {
  const names = (s: (typeof sections.value)[number]) => [...s.rows.flatMap((r) => (r.kind === 'member' ? [r.member.name] : r.crew.map((m) => m.name))), ...(s.party?.quiet.map((q) => q.name) ?? [])];
  fades = new Map(sections.value.map((s) => [s.key, fades.get(s.key) ?? !names(s).some((n) => drawn.has(n.toLowerCase()))]));
  drawn = new Set(sections.value.flatMap(names).map((n) => n.toLowerCase()));
  return fades;
});
/** Status cards are about the orgs: none with the org overlay off, and no "waiting" hint over a party. */
const card = computed(() => {
  if (props.state.orgOn === false) return null;
  if (view.value && props.state.status === 'live') return null;
  return overlayCard({ status: props.state.status, message: props.state.message, sections: rawSections.value }, props.state.gameSinceMs ?? null);
});
/** Which orgs / party a status card is about (not shown once live: the section headers say it). */
const cardLabel = computed(() => (props.state.status === 'live' || props.state.status === 'no-source' ? null : rawSections.value.map((s) => s.source.label).join(' · ') || null));

/**
 * Auto-fit to the height the window may use (`maxHeight`, CSS px before scaling): full layout, else
 * compact, else collapse the lowest sections to their header (never the main org's). Each candidate is
 * rendered and measured inside one tick, so nothing in between is painted.
 */
const root = ref<HTMLElement | null>(null);
const plan = ref<FitPlan>({ compact: false, collapsed: 0 });
let fitRun = 0;
async function refit() {
  const run = ++fitRun;
  const measure = async (p: FitPlan) => {
    plan.value = p;
    await nextTick();
    return root.value?.offsetHeight ?? 0;
  };
  const best = await planFit(sections.value.length, props.state.compact, props.state.maxHeight, measure);
  if (run === fitRun) plan.value = best;
}
watch(() => [sections.value, props.state.maxHeight, props.state.compact, card.value], () => void refit(), { flush: 'post', immediate: true });

/** A jump of a ship, asked for by any section that shows it (an org mate's ship may stand in the party's box). */
const tripOf = (tripKey: string, ship: string) => props.live?.trips[`${tripKey}:${ship}`] ?? (tripKey.startsWith('party:') ? rawSections.value.map((s) => props.live?.trips[`${s.source.scope}:${s.source.id}:${ship}`]).find((t) => t) : undefined) ?? null;
const subjects = computed<Subject[] | null>(() => {
  if (props.live?.hidden) return null;
  // Only what the server confirms now: after a gap the first values are new ones, for the party as for an org.
  const current = sections.value.filter((s) => (s.party ? props.state.partyLive !== false : props.state.status === 'live'));
  return current.flatMap((sec) =>
    sec.rows.flatMap((row): Subject[] => {
      if (row.kind === 'member') return [personSubject(`${sec.key}|${row.member.userId}`, row.member)];
      const mine = row.crew.some((m) => m.userId === sec.selfId) ? (props.live?.own ?? null) : null;
      return [
        shipSubject(`${sec.key}|${row.ship.key}`, row.ship, mine, tripOf(sec.tripKey, row.ship.key)),
        ...row.crew.map((m) => personSubject(`${sec.key}|${m.userId}`, m)),
      ];
    }),
  );
});
const places = new Map<string, Place>();
const drawnSections = computed(() => drawSections(sections.value, places, Date.now()));
// worked out once per word: a redraw must not shift a running animation
const delays = new Map<number, string>();
function leaving(word?: PartyWord) {
  if (!word) return undefined;
  if (!delays.has(word.id)) delays.set(word.id, `${Math.max(0, word.until - Date.now() - 300)}ms`);
  return { animationDelay: delays.get(word.id) };
}
/** Somebody kept in a crew after leaving. */
const goneWord = (sec: { wordOf: (n: string) => PartyWord | undefined }, m: { userId: string; name: string }) => (isGone(m) ? sec.wordOf(m.name) : undefined);

const { fx, now, calm } = useOverlayFx(() => subjects.value, () => props.state.effects);
/** Everybody aboard a ship, with its missile lamp; your own row hears it from your own game, which is sooner. */
const missiles = useMissiles(() => Object.fromEntries((subjects.value ? sections.value : []).flatMap((sec) =>
  sec.rows.flatMap((row) => (row.kind === 'member' ? [row.member] : row.crew).flatMap((m) =>
    m.status === 'ship' && !(row.kind === 'member' ? row.gone : isGone(m))
      ? [[`${sec.key}|${m.userId}`, (m.userId === sec.selfId && props.live?.own ? props.live.own.missile : m.missile) ?? null]]
      : []))))));

const compact = computed(() => props.state.compact || plan.value.compact);
const collapsed = (i: number) => isCollapsed(plan.value, i, sections.value.length);
</script>

<template>
  <div ref="root" class="po" :class="{ compact }">
    <section v-for="(sec, i) in drawnSections" :key="sec.key" class="sec" :class="{ folded: collapsed(i), appear: fading.get(sec.key) }" data-test="overlay-section">
    <header class="head">
      <span class="label">{{ sec.source.scope === 'party' ? 'Party' : 'Org' }}</span>
      <span class="title">{{ sec.source.label }}</span>
      <span class="count">{{ sec.party ? `${sec.party.size} in party` : `${sec.online} online` }}</span>
    </header>
    <div v-if="collapsed(i)" class="more" data-test="overlay-more">{{ sec.shownOnline ? `+${sec.shownOnline} more online` : 'Nobody else online' }}</div>

    <div v-else-if="sec.rows.length" class="list">
      <template v-for="row in sec.rows" :key="row.key">
        <section v-if="row.kind === 'ship'" class="ship" :class="{ collapsed: !row.expanded }">
          <ShipHead :ship="row.ship" :crew="row.crew.filter((m) => !isGone(m)).length" :names="row.expanded ? '' : row.crew.map((m) => [m.name, sec.wordOf(m.name)?.text.toLowerCase()].filter(Boolean).join(' ')).join(' · ')" :compact="compact" :fx="fx[`${sec.key}|${row.ship.key}`]" :calm="calm" :now="now" />
          <MissileRing v-if="!row.expanded && row.crew.some((m) => missiles[`${sec.key}|${m.userId}`])" :calm="calm" class="on-ship" />
          <div v-if="row.expanded" class="crew">
            <MemberRow v-for="m in row.crew" :key="m.userId" :member="m" :compact="compact" :self="m.userId === sec.selfId" :fx="fx[`${sec.key}|${m.userId}`]" :calm="calm" :missile="!!missiles[`${sec.key}|${m.userId}`]" :word="sec.wordOf(m.name)" :gone="!!goneWord(sec, m)" :class="{ leaving: goneWord(sec, m) }" :style="leaving(goneWord(sec, m))" nested />
          </div>
        </section>
        <MemberRow v-else :member="row.member" :compact="compact" :self="row.member.userId === sec.selfId" :fx="fx[`${sec.key}|${row.member.userId}`]" :calm="calm" :missile="!!missiles[`${sec.key}|${row.member.userId}`]" :word="row.gone?.word ?? sec.wordOf(row.member.name)" :gone="!!row.gone" :class="{ leaving: row.gone }" :style="leaving(row.gone?.word)" />
      </template>
    </div>
    <div v-if="sec.party && (sec.quiet.length || sec.party.more)" class="quiet" data-test="party-quiet">
      <div v-for="m in sec.quiet" :key="m.key" class="quiet-name" :class="{ gone: m.gone, leaving: m.gone }" :style="m.gone ? leaving(m.word) : undefined"><span>{{ m.name }}</span><PartyWordTag v-if="m.word" :key="m.word.id" :word="m.word" /></div>
      <div v-if="sec.party.more" class="quiet-more">{{ sec.party.more }} more</div>
    </div>
    </section>

    <div v-if="card" class="card" :class="card.tone" data-test="overlay-card">
      <div class="card-title">{{ card.title }}</div>
      <div v-if="card.detail" class="card-detail">{{ card.detail }}</div>
      <div v-if="cardLabel" class="card-src">{{ cardLabel }}</div>
    </div>
  </div>
</template>

<style scoped>
.po {
  width: 100%;
  font-family: 'Inter', 'Segoe UI', system-ui, sans-serif;
  font-variant-numeric: tabular-nums;
  color: #ececf1;
  user-select: none;
}
.head {
  display: flex;
  align-items: baseline;
  gap: 8px;
  padding: 6px 10px;
  background: rgba(11, 11, 14, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-top: 2px solid var(--th-acc, rgb(132, 132, 252));
}
.label,
.count {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
}
.label {
  color: var(--th-acc, rgb(132, 132, 252));
}
.title::before {
  /* the party has no title: the line keeps the height and baseline an org's header has */
  content: '\200b';
}
.title {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.count {
  color: #a1a1ae;
}
.count.warn {
  color: #fbbf24;
}
.sec.appear {
  /* a section of people not seen a moment ago fades in instead of popping, the party's and an org's alike */
  animation: sec-in 0.6s ease-out;
}
.sec + .sec {
  margin-top: 8px;
}
@keyframes sec-in {
  from {
    opacity: 0;
  }
}
.compact .sec + .sec {
  margin-top: 4px;
}
.more {
  padding: 3px 10px 4px;
  background: rgba(11, 11, 14, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-top: 0;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: #a1a1ae;
}
.quiet {
  margin-top: 4px;
  padding: 3px 10px 4px;
  background: rgba(11, 11, 14, 0.9);
  border: 1px solid rgba(255, 255, 255, 0.1);
  font-size: 12px;
  line-height: 1.45;
}
.quiet-name {
  display: flex;
  align-items: baseline;
  gap: 6px;
  min-width: 0;
}
.quiet-name > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* who left: the row closes as the word ends */
.leaving {
  overflow: hidden;
  animation: close 0.3s ease-in forwards;
}
.quiet-name.gone {
  opacity: 0.7;
}
@keyframes close {
  from {
    max-height: 48px;
  }
  to {
    max-height: 0;
    padding-top: 0;
    padding-bottom: 0;
    border-width: 0;
    opacity: 0;
  }
}
.quiet {
  color: #8b8b99;
}
.quiet-name {
  font-weight: 600;
}
.quiet-more {
  font-size: 11px;
}
.compact .quiet {
  margin-top: 2px;
  padding: 1px 8px 2px;
  font-size: 11px;
}
.sec + .card {
  margin-top: 8px;
}
.card {
  padding: 8px 10px;
  margin-bottom: 6px;
  background: rgba(11, 11, 14, 0.92);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-left: 3px solid var(--th-acc, rgb(132, 132, 252));
}
.card.warn {
  border-left-color: #fbbf24;
}
.card-title {
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.06em;
}
.card-detail {
  margin-top: 2px;
  font-size: 11px;
  color: #a1a1ae;
}
.card-src {
  margin-top: 4px;
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.16em;
  text-transform: uppercase;
  color: var(--th-acc, rgb(132, 132, 252));
}
.list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  margin-top: 4px;
}
.compact .list {
  gap: 2px;
}
/* a ship whose crew is folded away: on the ship itself */
.ship.collapsed { position: relative; }
.on-ship { position: absolute; top: 4px; right: 6px; }
/* one box per ship: the crew stand in it with space between them, no boxes of their own */
.ship {
  border: 1px solid rgba(255, 255, 255, 0.1);
  background: rgba(11, 11, 14, 0.9);
}
.crew {
  display: flex;
  flex-direction: column;
  padding: 0 0 2px;
}
</style>
