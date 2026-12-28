<script setup lang="ts">
/** One event in its own window: the feed's words for it, who was in it, what happened, where. */
import { computed, onMounted, ref } from 'vue';
import '../window-bar.css';
import '../telemetry/theme.css';
import TelemetryName from '../components/TelemetryName.vue';
import LinkedText from '../components/feed/LinkedText.vue';
import WikiName from '../components/feed/WikiName.vue';
import { wikiPage } from '../composables/useWikiLinks';
import { playerAsk } from '../../shared/wiki-names';
import { useEntityResolver } from '../composables/useEntityResolver';
import { eventAsks, eventDetails, type DetailPerson } from '../../shared/event-details';
import { itemName, type ItemNames } from '../../shared/item-names';
import type { KillEvent } from '../../shared/types';

const event = ref<KillEvent | null>(null);
const me = ref('');
const failed = ref(false);
const entities = ref(new Map<string, { name: string; npc: boolean }>());
/** Pictures that did not load are left out. */
const broken = ref(new Set<string>());

/** Website pages of the names in this event, keyed `kind:id`. */
const pages = ref<Record<string, string>>({});
const names = {
  name: (id: string) => entities.value.get(id)?.name ?? id,
  isNpc: (id: string) => entities.value.get(id)?.npc ?? false,
};
const details = computed(() => event.value && eventDetails(event.value, { ...names, me: me.value, page: (kind, id) => pages.value[`${kind}:${id}`] }));
const playerPage = (p: DetailPerson) => (event.value ? wikiPage(playerAsk(event.value, p.id, p.npc)) : undefined);
const when = computed(() => (event.value ? new Date(event.value.timestamp).toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : ''));
/** The app's public files sit next to this page (dist/ when installed, the dev server root in development). */
const logo = new URL('voidlog-icon-colour.png', document.baseURI).href;
const map = (id: string) => void window.logMonitorApi?.openMapAt?.(id);
const org = (p: DetailPerson) => [p.org, p.orgSid && `[${p.orgSid}]`].filter(Boolean).join(' ');

onMounted(async () => {
  try {
    const data = await window.logMonitorApi.getPassedEventData();
    if (!data) throw new Error('No event data received');
    me.value = (await window.logMonitorApi.getLastLoggedInUser?.().catch(() => '')) || (data as any).playerName || '';
    event.value = data as unknown as KillEvent;
    const e = event.value;
    const { resolveEntity } = useEntityResolver();
    const ids = [...e.killers, ...e.victims, e.vehicleType, e.weapon, (e as any).attackerShip].filter((id): id is string => !!id);
    const guessed = new Set<string>();
    await Promise.all([...new Set(ids)].map(async (id) => {
      const r = await resolveEntity(id);
      entities.value.set(id, { name: r.displayName, npc: r.isNpc });
      if (r.matchMethod === 'fallback' || r.matchMethod === 'pattern') guessed.add(id);
    }));
    // a weapon the server has no name for: the game's own name from the app's list, not a tidied code
    const code = e.weapon?.replace(/_\d{6,}$/, '');
    if (code && guessed.has(e.weapon!)) {
      const list = (await import('../../shared/data/item-names.json')).default as ItemNames;
      if (list[code.toLowerCase()]) entities.value.set(e.weapon!, { name: itemName(code, list), npc: false });
    }
    document.title = details.value!.title;
    // the links come after the words: without them everything reads the same
    pages.value = (await window.logMonitorApi.eventPageLinks?.(eventAsks(e, names)).catch(() => ({}))) ?? {};
  } catch (error) {
    console.error('Error loading event data:', error);
    failed.value = !event.value;
  }
});
</script>

<template>
  <div class="tl ed-window">
    <!-- The window's bar, as in the other windows: the window is dragged by it, the window buttons sit on its right. -->
    <header class="ed-bar">
      <i class="window-drag" aria-hidden="true" />
      <img :src="logo" alt="" />
      <span class="ed-label">VOIDLOG.GG</span>
      <span class="ed-name">Event details</span>
    </header>
    <!-- Takes the focus a new window gets, so the keys scroll the page and no link looks picked. -->
    <main class="ed-body" tabindex="0">
      <p v-if="failed" class="tl-empty" role="alert">This event could not be loaded.</p>
      <article v-else-if="details && event" class="ed-page" data-test="event-details">
        <div class="ed-meta">
          <span class="ed-badge" :class="details.tone">{{ details.label }}</span>
          <time :datetime="event.timestamp">{{ when }}</time>
          <span v-if="details.place"><LinkedText :text="details.place.text" :places="details.place.id ? [{ text: details.place.text, id: details.place.id }] : []" /></span>
          <span v-if="details.mode" class="ed-badge">{{ details.mode }}</span>
          <span v-if="details.private" class="ed-badge">Private</span>
        </div>
        <h1>{{ details.title }}</h1>
        <p v-if="details.lead" class="ed-lead">{{ details.lead }}</p>
        <button v-if="details.place?.id" type="button" class="ed-action" @click="map(details.place.id)">Show on map</button>

        <section v-if="details.people.length">
          <h2 class="tl-sub">Who</h2>
          <ul class="ed-people">
            <li v-for="p in details.people" :key="p.role + p.id" :class="{ you: p.you }">
              <img v-if="p.avatar && !broken.has(p.avatar)" :src="p.avatar" alt="" @error="broken.add(p.avatar)" />
              <span v-else class="ed-initial" aria-hidden="true">{{ p.name.charAt(0) }}</span>
              <div class="ed-who">
                <span class="tl-k">{{ p.role }}<template v-if="p.you"> · You</template><template v-if="p.npc"> · NPC</template></span>
                <b v-if="p.page"><WikiName :page="p.page">{{ p.name }}</WikiName></b>
                <b v-else><TelemetryName :id="p.id" :page="playerPage(p)">{{ p.name }}</TelemetryName></b>
                <span v-if="p.org"><LinkedText :text="org(p)" :names="p.orgSid ? [{ text: org(p), kind: 'org', id: p.orgSid }] : []" /></span>
                <span v-if="p.affiliated">Also in {{ p.affiliated.join(', ') }}</span>
                <span v-if="p.ship"><WikiName :page="p.shipPage">{{ p.ship }}</WikiName></span>
                <span v-if="p.enlisted || p.record" class="ed-dim">{{ [p.enlisted && `Enlisted ${p.enlisted}`, p.record && `Record ${p.record}`].filter(Boolean).join(' · ') }}</span>
                <a v-if="p.profile" :href="p.profile" target="_blank" rel="noopener">RSI profile</a>
              </div>
            </li>
          </ul>
        </section>

        <section v-for="s in details.sections" :key="s.title">
          <h2 class="tl-sub">{{ s.title }}</h2>
          <dl class="tl-cells ed-facts">
            <div v-for="f in s.facts" :key="f.label">
              <dt class="tl-k">{{ f.label }}</dt>
              <dd><WikiName v-if="f.to" :page="f.to">{{ f.value }}</WikiName><LinkedText v-else :text="f.value" :places="f.places" /></dd>
            </div>
          </dl>
        </section>
      </article>
    </main>
  </div>
</template>

<style>
/* The title bar library wraps the page in its own scrolling box below the bar; ours is the bar. */
.cet-container { position: relative !important; top: 0 !important; overflow: hidden !important; }
</style>

<style scoped>
.ed-window { height: 100vh; display: flex; flex-direction: column; overflow: hidden; }
/* 142 px on the right belong to the window buttons (window-bar.css). */
.ed-bar { position: relative; flex: none; display: flex; align-items: center; gap: 10px; height: 56px; padding: 0 142px 0 16px; background: var(--tl-panel); border-bottom: 1px solid var(--tl-line); user-select: none; }
.ed-bar img { width: 22px; height: 22px; }
.ed-label { font-size: 10.5px; font-weight: 700; letter-spacing: 0.16em; color: var(--tl-dim); }
.ed-name { font-size: 14px; font-weight: 600; color: var(--tl-strong); white-space: nowrap; }
.ed-body { flex: 1; min-height: 0; overflow: auto; display: flex; }
.tl .ed-body:focus-visible { outline: none !important; }
.ed-page { width: 100%; max-width: 760px; height: max-content; margin: 0 auto; padding: 20px 22px; display: flex; flex-direction: column; gap: 12px; align-items: flex-start; }
.ed-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 14px; color: var(--tl-dim); }
.ed-badge { padding: 2px 8px; border: 1px solid var(--tl-line); font-size: 10.5px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; color: var(--tl-dim); }
.ed-badge.bad { color: var(--tl-bad); border-color: color-mix(in srgb, var(--tl-bad) 45%, transparent); }
.ed-badge.good { color: var(--tl-ok); border-color: color-mix(in srgb, var(--tl-ok) 45%, transparent); }
h1 { margin: 0; font-size: 22px; line-height: 1.25; color: var(--tl-strong); overflow-wrap: anywhere; }
.ed-lead { color: var(--tl-dim); overflow-wrap: anywhere; }
.tl button.ed-action { padding: 6px 14px; border: 1px solid var(--tl-line); font-weight: 600; }
.tl button.ed-action:hover { border-color: var(--tl-acc); }
section { align-self: stretch; margin-top: 6px; }
h2 { margin: 0 0 8px; }
.ed-people { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: var(--tl-gap); }
.ed-people li { display: flex; gap: 12px; padding: 12px; background: var(--tl-panel); min-width: 0; }
.ed-people li.you { box-shadow: inset 2px 0 0 var(--tl-acc); }
.ed-people img, .ed-initial { width: 48px; height: 48px; flex: none; object-fit: cover; }
.ed-initial { display: grid; place-items: center; background: var(--tl-raise); font-size: 18px; font-weight: 700; color: var(--tl-dim); }
.ed-who { display: flex; flex-direction: column; gap: 2px; min-width: 0; overflow-wrap: anywhere; align-items: flex-start; }
.ed-who b { font-size: 15px; color: var(--tl-strong); }
.ed-dim { color: var(--tl-faint); }
/* here a name with a page shows it, as "RSI profile" beside it does */
.ed-page :deep(.wiki-name) { color: var(--th-acc-hi, #c7c7ff); }
a { color: var(--tl-acc-hi); text-decoration: none; }
a:hover { text-decoration: underline; }
.ed-facts { margin: 0; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); }
dt { display: block; }
dd { margin: 2px 0 0; font-weight: 600; color: var(--tl-strong); overflow-wrap: anywhere; }
</style>
