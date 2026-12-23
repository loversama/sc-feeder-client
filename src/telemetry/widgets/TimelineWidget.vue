<script setup lang="ts">
/** What happened, newest first. The filters stand in the header, in a narrow panel in a row under it. */
import { computed, ref } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import LinkedText from '../../components/feed/LinkedText.vue';
import { agoText, clockTime, eventView, foldEvents, isNoiseEvent } from '../../../shared/telemetry/live-model';
import { useTelemetry } from '../useTelemetry';

const { events, now } = useTelemetry();
const FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'alerts', label: 'Alerts' },
  { key: 'ship', label: 'Ship' },
  { key: 'you', label: 'Character' },
] as const;
const filter = ref<(typeof FILTERS)[number]['key']>('all');
const views = computed(() => events.value.filter((e) => !isNoiseEvent(e)).map(eventView));
const shown = computed(() =>
  foldEvents(views.value.filter((e) =>
    filter.value === 'all' ? true : filter.value === 'alerts' ? e.severity !== 'info' : filter.value === 'ship' ? ['ship', 'flight', 'combat', 'power', 'warn'].includes(e.kind) : ['vitals', 'crew'].includes(e.kind),
  )),
);
/** A possible ship service: his one-click answer (stored on this PC; Spending follows it). */
const answer = (id: string, a: 'yes' | 'no' | null) => window.voidlogTelemetry?.answerService?.(id, a).catch(() => false);
const ANSWERED = { yes: 'Counted as ship services.', no: 'Not ship services.' } as const;
</script>

<template>
  <TlPanel title="Timeline" :tag="views.length ? `${shown.length}` : ''" flush>
    <template #actions>
      <div v-if="views.length" class="seg head" role="group" aria-label="Filter events">
        <button v-for="f in FILTERS" :key="f.key" type="button" :aria-pressed="filter === f.key" :class="{ on: filter === f.key }" @click="filter = f.key">{{ f.label }}</button>
      </div>
    </template>
    <div class="tw">
      <div v-if="views.length" class="seg row" role="group" aria-label="Filter events">
        <button v-for="f in FILTERS" :key="f.key" type="button" :aria-pressed="filter === f.key" :class="{ on: filter === f.key }" @click="filter = f.key">{{ f.label }}</button>
      </div>
      <ol v-if="shown.length" class="list">
        <li v-for="e in shown" :key="e.key" :class="e.severity">
          <time :title="clockTime(e.at)">{{ clockTime(e.at) }}</time><span class="tg">{{ e.tag }}</span><span class="tx"><LinkedText :text="e.text" :names="e.names" /><b v-if="e.times > 1">×{{ e.times }}</b><span v-if="e.service" class="svc"><template v-if="e.service.answer">{{ ANSWERED[e.service.answer] }} <button type="button" @click="answer(e.service.id, null)">Undo</button></template><template v-else>Ship services? <button type="button" @click="answer(e.service.id, 'yes')">Yes, it was</button><button type="button" @click="answer(e.service.id, 'no')">No</button></template></span></span><span class="ag">{{ agoText(now, e.at) }}</span>
        </li>
      </ol>
      <p v-else class="tl-empty">{{ views.length ? 'Nothing in this filter.' : 'Nothing has happened yet.' }}</p>
    </div>
  </TlPanel>
</template>

<style scoped>
.tw { height: 100%; display: flex; flex-direction: column; }
.seg { flex: none; display: flex; align-items: stretch; gap: 2px; }
.seg button { padding: 0 8px; background: none; font-size: 10px; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; color: var(--tl-faint); cursor: pointer; }
.seg button:hover { color: var(--tl-strong); }
.seg button.on { color: var(--tl-strong); box-shadow: inset 0 -2px 0 var(--tl-acc); }
.seg.head { align-self: stretch; }
.seg.row { display: none; min-height: 26px; padding: 0 6px; border-bottom: 1px solid var(--tl-line-soft); }
@container p (max-width: 439px) { .seg.head { display: none; } .seg.row { display: flex; } }
/* by touch: 44 px to hit, the header grows with it */
@media (pointer: coarse) { .seg button { min-height: 44px; min-width: 44px; } }
.list { flex: 1; min-height: 0; margin: 0; padding: 0; list-style: none; overflow-y: auto; }
li { display: grid; grid-template-columns: 40px 82px minmax(0, 1fr) auto; align-items: baseline; gap: 8px; min-height: 29px; padding: 6px 12px; border-bottom: 1px solid var(--tl-line-soft); font-size: 12.5px; }
time, .ag { color: var(--tl-faint); font-size: 11.5px; white-space: nowrap; }
.tg { font-weight: 800; font-size: 10px; letter-spacing: 0.12em; text-transform: uppercase; color: var(--tl-acc-hi); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.tx { min-width: 0; overflow-wrap: anywhere; }
.tx b { margin-left: 6px; font-weight: 700; color: var(--tl-dim); }
.svc { display: block; margin-top: 2px; font-size: 11.5px; color: var(--tl-dim); }
.svc button { margin-left: 6px; padding: 0; background: none; color: var(--tl-acc-hi); font-size: 11.5px; font-weight: 600; cursor: pointer; }
.svc button:hover { text-decoration: underline; }
li.warn .tg, li.warn .ag { color: var(--tl-warn); }
li.alert .tg, li.alert .ag { color: var(--tl-bad); }
li.alert { background: color-mix(in srgb, var(--tl-bad) 8%, transparent); }
li.alert .tx { font-weight: 600; color: var(--tl-strong); }
@container w (max-height: 110px) { .seg.row { display: none; } }
@container w (max-width: 330px) { li { grid-template-columns: 40px minmax(0, 1fr) auto; } .tg { display: none; } }
</style>
