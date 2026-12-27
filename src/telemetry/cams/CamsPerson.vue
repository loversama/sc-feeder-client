<script setup lang="ts">
/** One person on foot: cam, figure, name, pulse, trace, rings. `size`: on the wall, or in the strip and low row. */
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import CamsPicture from './CamsPicture.vue';
import CamsFigure from './CamsFigure.vue';
import CamsTrace from './CamsTrace.vue';
import { fitGauges, spoken, WORD, type GaugeKey, type Person } from './rules/room';
import type { Cam } from './rules/cams';

const props = withDefaults(defineProps<{ person: Person; cams?: Map<string, Cam> | null; size?: 'wall' | 'strip'; tall?: boolean; effect?: boolean; gear?: unknown }>(), { gear: undefined, cams: null, size: 'wall', tall: false, effect: false });
const emit = defineEmits<{ pick: [id: string] }>();
/** The low row has no cams, only vitals. Everywhere else the cam has its place, with a picture or without. */
const filming = computed(() => !!props.cams);

const ICON: Record<GaugeKey | 'heart', string> = {
  heart: 'M12 21s-8.500-5.300-8.500-11.500A4.700 4.700 0 0 1 12 6.800a4.700 4.700 0 0 1 8.500 2.700C20.500 15.700 12 21 12 21z',
  health: 'M9.500 3h5v6.500H21v5h-6.500V21h-5v-6.500H3v-5h6.500z',
  oxygen: 'M8.500 6.500a5.500 5.500 0 1 0 0 11 5.500 5.500 0 0 0 0-11zm0 2.800a2.700 2.700 0 1 1 0 5.400 2.700 2.700 0 0 1 0-5.400zM15.500 14c.3-1.900 1.500-2.700 3-2.700 1.700 0 2.900 1 2.900 2.500 0 1.200-.7 1.900-1.900 2.900l-1 .9h3V20h-6.300v-1.900l2.700-2.400c.7-.6 1-1 1-1.500 0-.5-.3-.8-.7-.8-.5 0-.8.3-.9 1z',
  water: 'M12 2.500S5 10.500 5 15a7 7 0 0 0 14 0c0-4.500-7-12.500-7-12.500z',
  food: 'M6 2v7a3 3 0 0 0 2 2.800V22h2.400V11.800A3 3 0 0 0 12.400 9V2H11v6H9.900V2H8.500v6H7.400V2zM18 2c-2.400 1.400-3.400 4.500-3.400 8v3.500h2V22H19V2z',
  hull: 'M12 2 9.500 9 3 15v2.500l6.500-1.500.5 4-2 1.500V23l4-1 4 1v-1.500l-2-1.500.5-4 6.500 1.500V15l-6.500-6z',
  shields: 'M12 2 4 5v6.500C4 16.500 7.500 20.500 12 22c4.500-1.500 8-5.500 8-10.500V5z',
};
const CIRC = 2 * Math.PI * 21;

const el = ref<HTMLElement | null>(null);
const icon = ref<SVGElement | null>(null);
const w = ref(0);
const h = ref(0);
let ro: ResizeObserver | undefined;
onMounted(() => {
  ro = new ResizeObserver(([e]) => {
    w.value = Math.round(e.contentRect.width);
    h.value = Math.round(e.contentRect.height);
  });
  if (el.value) ro.observe(el.value);
});
onBeforeUnmount(() => ro?.disconnect());

/** A cam and nothing else: the picture is the panel. */
const only = computed(() => filming.value && props.person.bpm === null && !props.person.gauges.length && !WORD[props.person.state]);
/** Under a cam the vitals are one strip: pulse, trace, rings. */
const filmed = computed(() => filming.value && !props.tall && props.size === 'wall');
const between = (lo: number, x: number, hi: number) => Math.round(Math.max(lo, Math.min(x, hi)));
/** Ring size, the gap between rings and the room for them, from the panel's own size. */
const rings = computed(() => {
  if (filmed.value) {
    const strip = between(46, h.value * 0.2, 104);
    const ring = between(26, Math.min(strip - 14, w.value * 0.082), 62);
    const pulse = 2.75 * between(22, Math.min(h.value * 0.125, w.value * 0.084), 58);
    // The trace keeps room for a beat or two.
    return { ring, gap: between(4, w.value * 0.014, 14), width: w.value - pulse - 30 - Math.max(56, Math.min((strip - 10) * 2.9, w.value * 0.24, 230)) };
  }
  const ring = between(28, Math.min(h.value * (props.tall ? 0.07 : 0.14), w.value * 0.09), 64);
  const side = 2 * between(10, w.value * 0.034, 26);
  const figure = props.tall ? 0 : Math.min(h.value * 0.57, w.value * 0.45);
  if (filming.value && props.tall) return { ring, gap: between(5, w.value * 0.02, 22), width: w.value * 0.64 - side };
  return { ring, gap: between(5, w.value * 0.02, 22), width: w.value - figure - side };
});
/** No pulse shared: health takes its place. */
const health = computed(() => (props.person.bpm === null && props.person.state !== 'dead' && props.person.state !== 'lost' ? (props.person.gauges.find((g) => g.key === 'health') ?? null) : null));
const fit = computed(() => fitGauges(props.size === 'strip' ? [] : props.person.gauges.filter((g) => g !== health.value), rings.value.width, rings.value.ring, rings.value.gap));
const gauges = computed(() => fit.value.list);
</script>

<template>
  <button
    ref="el"
    type="button"
    class="sol"
    :class="[`at-${size}`, person.state, { tall, 'with-cam': filming, only, 'cam-strip': filmed }]"
    :aria-label="spoken(person)"
    :style="{ '--gw': `${fit.ring}px`, '--gg': `${fit.gap}px` }"
    @click="emit('pick', person.id)"
  >
    <span class="in">
      <CamsPicture v-if="filming" :cams="cams!" :id="person.id" :name="person.name" :state="person.state" :effect="effect" :small="size === 'strip'" />
      <CamsFigure v-if="!only && !(filming && size === 'strip')" :person="person" :gear="gear" />
      <span v-if="!only" class="mon">
        <span v-if="!filming" class="hd"><b>{{ person.name }}</b><i v-if="WORD[person.state]">{{ WORD[person.state] }}</i></span>
        <span v-if="person.bpm !== null" class="num" :class="person.heart">
          <svg ref="icon" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.heart" /></svg>{{ person.bpm }}
        </span>
        <span v-else-if="health" class="num" :class="health.level">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON.health" /></svg>{{ health.pct }}
        </span>
        <span class="lane" :class="person.bpm !== null ? person.heart : health?.level">
          <CamsTrace v-if="person.bpm !== null" :bpm="person.bpm" :icon="icon" />
          <span v-else-if="person.state === 'dead'" class="flat" />
          <span v-else-if="health" class="bar"><span :style="{ width: `${health.pct}%` }" /></span>
        </span>
        <span v-if="gauges.length" class="vit">
          <span v-for="g in gauges" :key="g.key" class="g" :class="g.level" :title="`${g.label} ${g.pct}%`">
            <span class="o">
              <svg class="r" viewBox="0 0 48 48" aria-hidden="true"><circle class="t" cx="24" cy="24" r="21" /><circle class="v" cx="24" cy="24" r="21" :stroke-dasharray="CIRC" :stroke-dashoffset="CIRC * (1 - g.pct / 100)" /></svg>
              <svg class="k" viewBox="0 0 24 24" aria-hidden="true"><path :d="ICON[g.key]" /></svg>
            </span>
            <b v-if="g.level === 'warn' || g.level === 'bad'">{{ g.pct }}</b>
          </span>
        </span>
      </span>
    </span>
  </button>
</template>

<style scoped>
.sol { --c: var(--tl-acc); --face: var(--tl-panel); --b: 1px; --h: var(--tl-heart); cursor: pointer; position: relative; display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; padding: var(--b); border: 0; border-radius: 0; text-align: left; font: inherit; color: var(--tl-text); background: linear-gradient(180deg, color-mix(in srgb, var(--c) 55%, transparent), var(--tl-line) 60%); clip-path: polygon(12px 0, 100% 0, 100% calc(100% - 12px), calc(100% - 12px) 100%, 0 100%, 0 12px); container: sol / size; contain: layout paint size; }
.sol.hurt { --c: var(--tl-warn); --b: 2px; --face: #19160f; background: var(--c); }
.sol.down, .sol.dead { --c: var(--tl-bad); --b: 3px; --face: #1d1114; background: var(--c); }
.sol.lost { --c: var(--tl-faint); }
.in { width: 100%; height: 100%; display: grid; grid-template: minmax(0, 1fr) / minmax(0, min(57cqh, 45cqw)) minmax(0, 1fr); background: var(--face); clip-path: polygon(11px 0, 100% 0, 100% calc(100% - 11px), calc(100% - 11px) 100%, 0 100%, 0 11px); }
.sol:focus-visible { outline: none; } .sol:focus-visible .in { box-shadow: inset 0 0 0 3px var(--tl-acc-hi); } button.sol:hover .hd b { color: #fff; }
.mon { --pad: clamp(10px, 3.4cqw, 26px); min-width: 0; min-height: 0; display: flex; flex-direction: column; padding: clamp(7px, 3.4cqh, 20px) 0; border-left: 1px solid color-mix(in srgb, var(--c) 34%, transparent); }
.hd { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 8px; min-width: 0; padding: 0 var(--pad); min-height: 1.5em; font-size: clamp(14px, min(6.4cqh, 4.6cqw), 26px); }
.hd b { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 800; }
.hd i { flex: none; padding: 0.2em 0.45em; font-style: normal; font-weight: 800; font-size: max(11px, 0.72em); line-height: 1.2; letter-spacing: 0.12em; text-transform: uppercase; background: var(--tl-alarm); color: var(--tl-on-alarm); }
.lost .hd, .dead .hd { flex-wrap: wrap; gap: 2px 8px; } .lost .hd b { color: var(--tl-dim); } .lost .hd i { background: none; color: var(--tl-dim); border: 1px solid var(--tl-line); }
.down .hd i { animation: blink 1s steps(1) infinite; } @keyframes blink { 50% { background: transparent; color: var(--tl-alarm); } }
.num { --h: var(--tl-heart); flex: none; display: flex; align-items: center; gap: 0.2em; padding: 0 var(--pad); font-size: clamp(30px, min(21cqh, 13cqw), 104px); font-weight: 750; letter-spacing: -0.03em; line-height: 1.12; color: color-mix(in srgb, var(--h) 72%, #fff); font-variant-numeric: tabular-nums; }
.num svg { width: 0.42em; height: 0.42em; fill: var(--h); will-change: transform; }
.lane { --h: var(--tl-heart); --trace-bg: var(--face); position: relative; flex: 1 1 0; min-height: 0; max-height: 420px; margin: clamp(2px, 1.5cqh, 12px) 8px clamp(2px, 1.5cqh, 12px) 0; contain: strict; }
.num.warn, .lane.warn { --h: var(--tl-warn); } .num.bad, .lane.bad { --h: var(--tl-bad); }
.flat { position: absolute; left: 0; right: 0; top: 70%; height: 2px; background: var(--tl-bad); }
.bar { position: absolute; left: var(--pad); right: 8px; top: 50%; height: clamp(6px, 4cqh, 16px); transform: translateY(-50%); background: rgba(255, 255, 255, 0.09); } .bar span { display: block; height: 100%; background: var(--h); }
.vit { flex: none; display: flex; align-items: center; gap: var(--gg); margin-top: auto; padding: 0 var(--pad); }
.g { --g: var(--tl-acc-hi); display: flex; align-items: center; gap: calc(var(--gw) * 0.14); color: var(--g); } .g.warn { --g: var(--tl-warn); } .g.bad { --g: var(--tl-bad); }
.o { position: relative; width: var(--gw); height: var(--gw); display: grid; place-items: center; }
.r { position: absolute; inset: 0; width: 100%; height: 100%; transform: rotate(-90deg); fill: none; stroke-width: 3; } .r .t { stroke: rgba(255, 255, 255, 0.09); } .r .v { stroke: var(--g); } .warn .r, .bad .r { stroke-width: 4.500; }
.k { width: 46%; height: 46%; fill: currentColor; } .g b { font-size: calc(var(--gw) * 0.6); font-weight: 750; letter-spacing: -0.03em; line-height: 1; font-variant-numeric: tabular-nums; }
.lost .vit { opacity: 0.35; }

.tall .in { grid-template: minmax(0, 54%) minmax(0, 1fr) / 1fr; } .tall .mon { border-left: 0; border-top: 1px solid color-mix(in srgb, var(--c) 34%, transparent); }
.tall .num { font-size: clamp(30px, min(11cqh, 24cqw), 104px); } .tall .hd { font-size: clamp(14px, min(4cqh, 9cqw), 26px); }


.at-strip .in { grid-template: minmax(0, 1fr) / minmax(0, 46cqh) minmax(0, 1fr); } .at-strip .mon { --pad: 10px; padding: 7px 0 4px; } .at-strip .hd { font-size: 13px; min-height: 18px; } .at-strip .hd i { font-size: 10.5px; padding: 0.1em 0.35em; letter-spacing: 0.06em; }
.at-strip .num { font-size: clamp(20px, min(27cqh, 17cqw), 38px); }


/* with a cam: the picture takes the big place, the figure stands beside it, the vitals are a strip below */
.cam-strip .in { grid-template: minmax(0, 1fr) clamp(46px, 20cqh, 104px) / minmax(0, 1fr) clamp(84px, min(44cqh, 31cqw), 250px); }
.cam-strip .mon { grid-area: 2 / 1 / auto / span 2; flex-direction: row; align-items: stretch; padding: 0; border-left: 0; border-top: 1px solid color-mix(in srgb, var(--c) 40%, transparent); }
.cam-strip .num { width: 2.75em; padding: 0 0 0 10px; justify-content: space-between; font-size: clamp(22px, min(12.5cqh, 8.4cqw), 58px); }
.cam-strip .lane { margin: 5px 6px; } .cam-strip .vit { margin: 0; padding: 0 14px 0 4px; }

.tall.with-cam .in { grid-template: min(56.25cqw, 52cqh) minmax(0, 1fr) / minmax(0, 36%) minmax(0, 1fr); } .tall.with-cam .cam { grid-column: span 2; } .tall.with-cam .mon { border-top: 0; border-left: 1px solid color-mix(in srgb, var(--c) 34%, transparent); }
.at-strip.with-cam .in { grid-template: minmax(0, 1fr) / 1.15fr 1fr; }
.only .in { grid-template: minmax(0, 1fr) / 1fr !important; }
/* a figure beside the readings starts where they start */
.sol:not(.tall) .fig, .tall.with-cam .fig { --fig-at: 50% 0; }
.sol:not(.cam-strip):not(.tall) .fig { padding-top: clamp(7px, 3.4cqh, 20px); }
@media (prefers-reduced-motion: reduce) { .hd i { animation: none !important; } }
</style>
