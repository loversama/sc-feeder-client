<script setup lang="ts">
/**
 * The ship you got out of, as it was then: calm, a little dimmed, with its age. While a friend who shares with you
 * is still in it, it is live from their telemetry, with who is aboard. Readable from 220 x 150 px.
 */
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import ShipScope from '../parts/ShipScope.vue';
import PlaceName from '../parts/PlaceName.vue';
import TlBar from '../parts/TlBar.vue';
import { buildShip, lvlHull } from '../../../shared/telemetry/live-model';
import { shortAge } from '../../../shared/telemetry/last-ship';
import { stepSituation, type SituationState } from '../../../shared/telemetry/situation';
import { lampRows, warningWords } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';
import { lastSpeed } from './flight-format';

const { local, own, now, locked, looking, openPerson, lastShipLive, theirLastShip, watchLastShip } = useTelemetry();
// yours from this PC, another player's from their board: the same panel
const theirs = computed(() => (own.value ? null : theirLastShip.value));
const last = computed(() => {
  if (own.value) return local.value?.lastShip ?? null;
  const t = theirs.value;
  return t ? { leftAt: t.leftAt, destroyedAt: t.lost ? t.leftAt : null, place: t.place?.name ?? '', placeId: t.place?.id, vehicle: null } : null;
});
const left = computed(() => {
  const t = theirs.value;
  if (t) return { ...buildShip({ class_name: t.className }, undefined), name: t.name, hull: t.hull, shields: t.shields, faces: t.faces, flight: null, h2: null, qt: null };
  const l = own.value ? local.value?.lastShip : null;
  return l ? buildShip(l.vehicle, undefined) : null;
});
const gone = computed(() => !!last.value?.destroyedAt);

watch(() => own.value && looking.value && !!last.value && !gone.value, watchLastShip, { immediate: true });
onBeforeUnmount(() => watchLastShip(false));
/** The same kind of ship as the one left, or it is not shown. */
const live = computed(() => {
  const l = own.value ? lastShipLive.value : null;
  if (!l || gone.value || !left.value) return null;
  // Your own ship, standing where you are: in an armistice zone its weapons are locked like yours.
  const s = buildShip(l.vehicle, undefined);
  const stands = locked.value && !!s.flight && s.landed;
  return s.className === left.value.className ? { ...l, ship: stands ? buildShip(l.vehicle, undefined, true) : s } : null;
});
const ship = computed(() => live.value?.ship ?? left.value);
const open = () => live.value?.person && openPerson(live.value.person, true);
const age = computed(() => shortAge((gone.value ? last.value?.destroyedAt : last.value?.leftAt) ?? 0, now.value));
const isLive = computed(() => !!live.value || !!theirs.value?.live);
const tag = computed(() => (gone.value ? 'Lost' : isLive.value ? 'Live' : own.value ? 'As you left it' : 'As they left it'));
const stood = computed(() => (ship.value?.flight ? (ship.value.landed ? 'Landed' : 'In flight') : ''));
const speed = computed(() => (live.value ? lastSpeed(live.value.ship) : ''));
// "shields down" needs a memory (a shield that was up), as on the ship panel
const situation = shallowRef<SituationState | null>(null);
let heardAt = 0;
watch(lastShipLive, () => (heardAt = Date.now()), { immediate: true });
// on the clock too: what ends by itself, or has gone quiet, must not stay up
watch([() => live.value?.ship, now], ([s]) => (situation.value = s ? stepSituation(situation.value, { at: performance.now(), ship: s, trip: null, ageMs: Date.now() - heardAt }) : null), { immediate: true });
const warnings = computed(() => (live.value ? warningWords(lampRows(live.value.ship), situation.value?.problems ?? []) : []));
// one line each, so that the panel holds it all in its small size
const aboard = computed(() => live.value?.crew.map((c) => (c.seat || c.role ? `${c.name} (${c.seat || c.role})` : c.name)).join(', ') ?? '');
// hull and shields always have their place; the fuels only when the game gave them
const bars = computed(() => [
  { k: 'Hull', v: ship.value?.hull ?? null, cls: lvlHull(ship.value?.hull ?? null), bar: undefined, word: '' },
  // at nothing a word, as on the ship panel: down when shot away, else off
  { k: 'Shields', v: ship.value?.shields ?? null, cls: '', bar: 'var(--tl-shield)', word: ship.value?.shields === 0 ? (gone.value || warnings.value.some((w) => /shields? down/i.test(w.text)) ? 'Down' : 'Off') : '' },
]);
const fuels = computed(() => [{ k: 'Hydrogen', v: ship.value?.h2 ?? null }, { k: 'Quantum fuel', v: ship.value?.qt ?? null }].filter((r) => r.v !== null));
</script>

<template>
  <TlPanel title="Last ship" :tag="ship && last ? tag : ''" :tone="gone || warnings.some((w) => w.level === 'bad') ? 'bad' : 'acc'">
    <component
      :is="live?.person ? 'button' : 'div'"
      v-if="ship && last"
      class="ls"
      :class="{ gone, live: isLive }"
      :type="live?.person ? 'button' : undefined"
      :aria-label="live?.person ? `Open ${live.person.username}'s telemetry` : undefined"
      @click="open"
    >
      <div class="dial">
        <ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" compact />
      </div>
      <div class="info">
        <p class="head"><b class="name">{{ ship.name }}</b><span class="tl-k">{{ age }}</span></p>
        <strong v-if="stood && !gone" class="state">{{ stood }}<template v-if="speed"> · {{ speed }}</template><span v-if="!live && last.place" class="at">, <PlaceName :id="'placeId' in last ? last.placeId : undefined" :name="last.place" /></span></strong>
        <strong v-else-if="!live && last.place" class="state only">{{ gone ? 'Lost at' : 'Left at' }} <PlaceName :id="'placeId' in last ? last.placeId : undefined" :name="last.place" /></strong>
        <span v-if="live" class="crew" :title="aboard">{{ aboard }}</span>
        <span v-if="warnings.length" class="warns" :title="warnings.map((w) => w.text).join(', ')"><span v-for="w in warnings" :key="w.text" class="warn" :class="w.level">{{ w.text }}</span></span>
        <div class="bars">
          <div v-for="r in bars" :key="r.k">
            <p><span class="tl-k">{{ r.k }}</span><b class="tl-v v-row" :class="r.cls">{{ r.word || (r.v === null ? '—' : `${r.v}%`) }}</b></p>
            <TlBar :pct="r.v" :tone="r.cls === 'warn' || r.cls === 'bad' ? r.cls : ''" :style="r.bar && !r.cls ? { '--bar': r.bar } : undefined" />
          </div>
        </div>
        <div v-if="fuels.length" class="fuels"><p v-for="r in fuels" :key="r.k"><span class="tl-k">{{ r.k }}</span><b class="tl-v v-row">{{ r.v }}%</b></p></div>
        <div v-if="!live && last.place" class="where"><span class="tl-k">{{ gone ? 'Lost at' : 'Left at' }}</span><b class="tl-v v-row"><PlaceName :id="'placeId' in last ? last.placeId : undefined" :name="last.place" /></b></div>
      </div>
    </component>
  </TlPanel>
</template>

<style scoped>
.ls { height: 100%; display: grid; grid-template-columns: minmax(0, 2fr) minmax(150px, 3fr); align-items: center; gap: 12px; overflow: hidden; }
.dial { width: min(100%, calc(100cqh - 4px)); justify-self: center; }
/* as it was left: grey, only what was damaged keeps its colour; live in full colour */
.ls:not(.live) .dial { --tl-acc: #77758a; --tl-shield: #77758a; }
.ls:not(.live) .info { --tl-acc: var(--tl-faint); --tl-shield: var(--tl-faint); --tl-strong: var(--tl-dim); }
.ls:not(.live) .bars :deep(.tl-bar) { --bar: var(--tl-faint); }
.at, .only { display: none; }
button.ls { width: 100%; border: 0; padding: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.info { min-width: 0; display: flex; flex-direction: column; gap: 6px; }
p { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin: 0; min-width: 0; }
.name { font-size: 13px; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.crew { font-size: 12px; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.warns { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.warn { font-size: 12px; font-weight: 700; color: var(--tl-warn); margin-right: 10px; }
.warn.bad { color: var(--tl-bad); }
.state { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11px; letter-spacing: 0.1em; text-transform: uppercase; color: var(--tl-acc); }
.bars { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.bars > div { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.fuels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
.where { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.where .tl-v { overflow: hidden; text-overflow: ellipsis; }
.gone .dial { opacity: 0.35; filter: grayscale(1); }
/* less room: the fuels go first, then where it was left, then the ring */
@container w (max-height: 165px) { .fuels { display: none; } }
/* low: where it stands and was left in one line */
@container w (max-height: 150px) { .where { display: none; } .at, .only { display: inline; } .info { gap: 4px; } .ls { grid-template-columns: minmax(80px, 2fr) minmax(150px, 5fr); } }
@container w (max-height: 70px) { .state { display: none; } }
/* higher than wide: the ring on top, large, the readings under it */
@container w (max-aspect-ratio: 1/1) and (min-height: 260px) { .ls { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; } .dial { width: min(100%, calc(100cqh - 170px)); } }
@container w (max-height: 46px) { .bars :deep(.tl-bar) { display: none; } }
@container w (max-width: 300px) { .ls { grid-template-columns: 72px minmax(0, 1fr); gap: 8px; } .bars { gap: 8px; } .bars .tl-k { letter-spacing: 0; } }
</style>
