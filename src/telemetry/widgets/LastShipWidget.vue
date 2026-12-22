<script setup lang="ts">
/**
 * The ship you got out of, as it was then: calm, a little dimmed, with its age. While a friend who shares with you
 * is still in it, it is live from their telemetry, with who is aboard. Readable from 220 x 150 px.
 */
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import TlPanel from '../parts/TlPanel.vue';
import ShipScope from '../parts/ShipScope.vue';
import PlaceName from '../parts/PlaceName.vue';
import { buildShip, lvlHull } from '../../../shared/telemetry/live-model';
import { stepSituation, type SituationState } from '../../../shared/telemetry/situation';
import { lampRows, warningWords } from '../../../shared/telemetry/systems';
import { useTelemetry } from '../useTelemetry';

const { local, now, looking, openPerson, lastShipLive, watchLastShip } = useTelemetry();
const last = computed(() => local.value?.lastShip ?? null);
const left = computed(() => (last.value ? buildShip(last.value.vehicle, undefined) : null));
const gone = computed(() => !!last.value?.destroyedAt);

watch(() => looking.value && !!last.value && !gone.value, watchLastShip, { immediate: true });
onBeforeUnmount(() => watchLastShip(false));
/** The same kind of ship as the one left, or it is not shown. */
const live = computed(() => {
  const l = lastShipLive.value;
  if (!l || gone.value || !left.value) return null;
  const s = buildShip(l.vehicle, undefined);
  return s.className === left.value.className ? { ...l, ship: s } : null;
});
const ship = computed(() => live.value?.ship ?? left.value);
const open = () => live.value?.person && openPerson(live.value.person, true);
const age = computed(() => {
  const at = last.value?.destroyedAt ?? last.value?.leftAt;
  if (!at) return '';
  const min = Math.floor((now.value - at) / 60_000);
  const what = gone.value ? 'destroyed' : 'left';
  return min < 1 ? `${what} just now` : min < 120 ? `${what} ${min} min ago` : `${what} ${Math.floor(min / 60)} h ago`;
});
const stood = computed(() => (ship.value?.flight ? (ship.value.landed ? 'Landed' : 'In flight') : ''));
const speed = computed(() => (live.value && !live.value.ship.landed && live.value.ship.speed !== null ? `${Math.round(live.value.ship.speed)} m/s` : ''));
// "shields down" needs a memory (a shield that was up), as on the ship panel
const situation = shallowRef<SituationState | null>(null);
watch(() => live.value?.ship, (s) => (situation.value = s ? stepSituation(situation.value, { at: performance.now(), ship: s, trip: null }) : null), { immediate: true });
const warnings = computed(() => (live.value ? warningWords(lampRows(live.value.ship), situation.value?.problems ?? []) : []));
// one line each, so that the panel holds it all in its small size
const aboard = computed(() => live.value?.crew.map((c) => (c.seat || c.role ? `${c.name} (${c.seat || c.role})` : c.name)).join(', ') ?? '');
// only what the game gave: a value it never sent has no row
const rows = computed(() => {
  const s = ship.value;
  if (!s) return [];
  const all: { k: string; v: number | null; cls: string }[] = [
    { k: 'Hull', v: s.hull, cls: lvlHull(s.hull) },
    { k: 'Shields', v: s.shields, cls: '' },
    { k: 'Hydrogen', v: s.h2, cls: '' },
    { k: 'Quantum fuel', v: s.qt, cls: '' },
  ];
  // live there is more to say: the fuels by their short names
  const SHORT: Record<string, string> = { Hydrogen: 'H2', 'Quantum fuel': 'QT' };
  return all.filter((r) => r.v !== null).map((r) => ({ ...r, fuel: r.k in SHORT, k: (live.value && SHORT[r.k]) || r.k }));
});
</script>

<template>
  <TlPanel title="Your ship" :tag="gone ? 'Destroyed' : live ? 'Live' : ''" :tone="gone || warnings.some((w) => w.level === 'bad') ? 'bad' : 'acc'">
    <component
      :is="live?.person ? 'button' : 'div'"
      v-if="ship && last"
      class="ls"
      :class="{ gone, live: !!live }"
      :type="live?.person ? 'button' : undefined"
      :aria-label="live?.person ? `Open ${live.person.username}'s telemetry` : undefined"
      @click="open"
    >
      <div class="dial">
        <ShipScope :class-name="ship.className" :name="ship.name" :type-hint="ship.typeHint" :hull="ship.hull" :shields="ship.shields" :faces="ship.faces" compact />
      </div>
      <div class="info">
        <b class="name">{{ ship.name }}</b>
        <strong v-if="stood && !gone" class="state">{{ stood }}<template v-if="speed"> · {{ speed }}</template></strong>
        <span v-if="live" class="crew" :title="aboard">{{ aboard }}</span>
        <span v-if="warnings.length" class="warns" :title="warnings.map((w) => w.text).join(', ')"><span v-for="w in warnings" :key="w.text" class="warn" :class="w.level">{{ w.text }}</span></span>
        <span v-if="!live" class="when">{{ age.charAt(0).toUpperCase() + age.slice(1) }}<template v-if="last.place"> · <PlaceName :name="last.place" /></template></span>
        <dl>
          <div v-for="r in rows" :key="r.k" :class="{ fuel: r.fuel }"><dt class="tl-k">{{ r.k }}</dt><dd class="tl-v" :class="r.cls">{{ r.v }}%</dd></div>
        </dl>
      </div>
    </component>
  </TlPanel>
</template>

<style scoped>
.ls { height: 100%; display: grid; grid-template-columns: minmax(0, 2fr) minmax(130px, 3fr); align-items: center; gap: 12px; overflow: hidden; }
.dial { width: min(100%, calc(100cqh - 4px)); justify-self: center; opacity: 0.7; }
.live .dial { opacity: 1; }
button.ls { width: 100%; border: 0; padding: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.crew { font-size: 12px; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.warns { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.warn { font-size: 12px; font-weight: 700; color: var(--tl-warn); margin-right: 10px; }
.warn.bad { color: var(--tl-bad); }
.live dl { grid-template-columns: repeat(auto-fit, minmax(96px, 1fr)); }
.gone .dial { opacity: 0.35; filter: grayscale(1); }
.info { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.name { font-size: 15px; color: var(--tl-strong); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.state { font-size: 13px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--tl-acc); }
.when { font-size: 12px; color: var(--tl-dim); }
dl { margin: 4px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(128px, 1fr)); gap: 2px 14px; }
dl > div { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; }
dt, dd { margin: 0; }
dd { font-size: 13px; font-weight: 600; color: var(--tl-text); }
/* live in its small size: a smaller dial, the values two by two */
@container w (max-width: 339px) {
  .ls.live { grid-template-columns: 72px minmax(0, 1fr); gap: 10px; }
  .live dl { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; }
  .live dt { letter-spacing: 0; }
  .live dd { font-size: 12px; }
}
/* too low for both lines of values: the fuels go, rather than half a line */
@container w (max-height: 150px) { .live .fuel { display: none; } }
@container w (max-height: 130px) { .dial { display: none; } .ls, .ls.live { grid-template-columns: minmax(0, 1fr); } }
</style>
