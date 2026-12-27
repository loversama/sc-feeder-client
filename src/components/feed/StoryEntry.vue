<script setup lang="ts">
/**
 * One kill, death, crash or ship loss: a row in the tone's colour, with the broken ship small in place of the icon
 * for your own ship stories (a setting); a bump is one line. What there is more of opens below. No timers: a hidden feed costs nothing.
 */
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { ShieldOff, Skull, Target, User, Bomb, ArrowRightToLine, ChevronDown, Lock } from 'lucide-vue-next';
import CrashIcon from './CrashIcon.vue';
import StoryName from './StoryName.vue';
import StoryPlace from './StoryPlace.vue';
import { noPicture, topViewUrl } from '../../../shared/overlay/overlay-format';
import { hasMore, insideWord, people, sentence, startsOpen, took, toneOf, type Story } from './story';

/** `open`: what the player chose, kept by the list; `atTop`: only then may a later death open an entry by itself. */
const props = withDefaults(defineProps<{ story: Story; time: string; open?: boolean; atTop?: boolean; private?: boolean; pictures?: boolean }>(), { open: undefined, atTop: true, pictures: true });
const emit = defineEmits<{ open: []; toggle: [open: boolean] }>();

const tone = computed(() => toneOf(props.story));
const words = computed(() => sentence(props.story));
const who = computed(() => people(props.story));
const rows = computed(() =>
  [
    { label: 'Died aboard', dead: true, list: who.value.died },
    { label: 'Aboard', dead: false, list: who.value.alive },
  ].filter((r) => r.list.length),
);

const expandable = computed(() => hasMore(props.story));
const word = computed(() => insideWord(props.story));
const withIt = computed(() => took(props.story));
const chosen = ref(props.open);
watch(() => props.open, (v) => (chosen.value = v));
const auto = ref(startsOpen(props.story));
watch(() => startsOpen(props.story), (v) => v && props.atTop && (auto.value = true));
const opened = computed(() => expandable.value && (chosen.value ?? auto.value));
const toggle = () => {
  chosen.value = !opened.value;
  emit('toggle', chosen.value);
};

/** Your own ship stories show the ship, if there is a picture of it and the player wants pictures. */
const url = computed(() =>
  props.pictures && tone.value !== 'other' && props.story.kind !== 'killed' && props.story.kind !== 'bump' ? topViewUrl(props.story.ship?.id) : null,
);
const failed = ref<string | null>(null);
watch(url, () => (failed.value = null));
const drawn = computed(() => !!url.value && failed.value !== url.value);
const pictureFailed = () => {
  if (!url.value) return;
  noPicture(url.value);
  failed.value = url.value;
};

const icon = computed(() => {
  switch (props.story.kind) {
    case 'destroyed': return tone.value === 'loss' ? ShieldOff : Target;
    case 'crash': return CrashIcon;
    case 'own-blown': return Bomb;
    default: return Skull;
  }
});
/** The picture in the tone's own colour: grey first (brightened), then that grey times the colour. */
const tint = `story-tint-${useId()}`;
const GREY = '.425 1.43 .144 0 -.075 .425 1.43 .144 0 -.075 .425 1.43 .144 0 -.075 0 0 0 1 0';
/** A colour matrix takes no CSS variable, so the theme's colour is read here, and again when the theme changes. */
const themed = ref('');
const readTone = () => (themed.value = getComputedStyle(document.documentElement).getPropertyValue(tone.value === 'win' ? '--th-acc' : '--th-alarm').trim());
onMounted(() => {
  readTone();
  window.addEventListener('voidlog:theme', readTone);
});
onBeforeUnmount(() => window.removeEventListener('voidlog:theme', readTone));
const colour = computed(() => {
  const hex = /^#([0-9a-f]{6})$/i.exec(themed.value)?.[1];
  const [r, g, b] = hex ? [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) : tone.value === 'win' ? [0.518, 0.518, 0.988] : [0.973, 0.443, 0.443];
  return `${r} 0 0 0 0 0 ${g} 0 0 0 0 0 ${b} 0 0 0 0 0 1 0`;
});
const key = (e: KeyboardEvent) => {
  if (e.target !== e.currentTarget) return;
  e.preventDefault();
  emit('open');
};
</script>

<template>
  <div v-if="story.kind === 'bump'" class="story line" role="button" tabindex="0" @click="emit('open')" @keydown.enter="key" @keydown.space="key">
    <ArrowRightToLine :size="13" class="line-icon" aria-hidden="true" />
    <span class="line-text"><template v-for="(p, i) in words" :key="i"><span v-if="'you' in p">{{ p.you }}</span><StoryName v-else-if="'person' in p" :person="p.person" :possessive="p.possessive" /><StoryPlace v-else-if="'ship' in p" :named="p.ship" kind="ship" /><StoryPlace v-else-if="'thing' in p" :named="p.thing" kind="place" /><template v-else>{{ p.text }}</template></template></span>
    <time>{{ time }}</time>
  </div>

  <div v-else class="story" :class="[tone, 'slim', { pictures }]" role="button" tabindex="0" @click="emit('open')" @keydown.enter="key" @keydown.space="key">
    <div class="body">
      <div v-if="drawn" class="ship" aria-hidden="true">
        <svg class="defs" width="0" height="0">
          <filter :id="tint" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" :values="GREY" /><feColorMatrix type="matrix" :values="colour" /></filter>
        </svg>
        <img class="half fore" :src="url!" alt="" loading="lazy" decoding="async" :style="{ filter: `url(#${tint})` }" @error="pictureFailed" />
        <img class="half aft" :src="url!" alt="" loading="lazy" decoding="async" :style="{ filter: `url(#${tint})` }" />
      </div>
      <span v-else class="mark" aria-hidden="true"><component :is="icon" :size="15" /></span>

      <div class="text">
        <div class="first">
          <div class="sentence"><template v-for="(p, i) in words" :key="i"><b v-if="'you' in p" class="you">{{ p.you }}</b><StoryName v-else-if="'person' in p" :person="p.person" :possessive="p.possessive" /><StoryPlace v-else-if="'ship' in p" :named="p.ship" kind="ship" /><StoryPlace v-else-if="'thing' in p" :named="p.thing" kind="place" /><template v-else>{{ p.text }}</template></template></div>
          <time><Lock v-if="private" :size="11" class="lock" aria-label="Private, only visible to you" />{{ time }}</time>
        </div>
        <div v-if="story.cause || story.weapon || story.inShip || withIt || expandable || story.place || story.mode" class="second">
          <div class="facts">
            <span v-if="story.cause">{{ story.cause }}</span>
            <span v-if="story.weapon">with <StoryPlace :named="story.weapon" kind="item" /></span>
            <span v-if="story.inShip">in a <StoryPlace :named="story.inShip" kind="ship" /></span>
            <span v-if="story.place"><StoryPlace :named="story.place" kind="place" /></span>
            <span v-if="withIt" class="took" :class="{ hidden: opened }"><template v-for="(p, i) in withIt" :key="i"><b v-if="'you' in p" class="you">{{ p.you }}</b><StoryName v-else-if="'person' in p" :person="p.person" /><template v-else-if="'text' in p">{{ p.text }}</template></template></span>
            <span v-if="story.mode === 'AC'"><span class="mode">Arena Commander</span></span>
          </div>
          <button v-if="expandable" type="button" class="toggle" :class="{ on: opened }" :aria-expanded="opened" :aria-label="`${word.text}, ${opened ? 'hide' : 'show'}`" @click.stop="toggle">
            <Skull v-if="word.icon === 'died'" :size="12" class="skull" aria-hidden="true" /><User v-else-if="word.icon === 'aboard'" :size="12" aria-hidden="true" />
            <span>{{ word.text }}</span>
            <ChevronDown :size="14" class="chevron" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>

    <Transition name="fold">
      <div v-if="opened" class="fold">
        <div class="clip">
          <div class="details">
            <div v-for="row in rows" :key="row.label" class="pair">
              <span class="label">{{ row.label }}</span>
              <span class="chips">
                <span v-for="p in row.list" :key="p.you ? '\u0000you' : p.name" class="chip" :class="{ you: p.you, dead: row.dead }">
                  <Skull v-if="row.dead" :size="12" aria-hidden="true" /><User v-else :size="12" aria-hidden="true" />
                  <span v-if="p.you">You</span><StoryName v-else :person="p" />
                </span>
              </span>
            </div>
            <div v-if="story.part && story.kind === 'crash'" class="pair"><span class="label">Hit with</span><span class="value">{{ story.part.charAt(0).toUpperCase() + story.part.slice(1) }}</span></div>
            <div v-if="story.yourShip" class="pair"><span class="label">Your ship</span><span class="value"><StoryPlace :named="story.yourShip" kind="ship" /></span></div>
            <div v-if="story.damage" class="pair"><span class="label">Damage</span><span class="value">{{ story.damage }}</span></div>
            <div v-if="story.about?.org || story.about?.note" class="pair">
              <span class="label">{{ story.about.name }}</span>
              <span class="value"><StoryPlace v-if="story.about.org" :named="story.about.org" kind="org" /> <small v-if="story.about.note">{{ story.about.note }}</small></span>
            </div>
            <div v-if="story.mode === 'PU'" class="pair"><span class="label">Mode</span><span class="value">Normal universe</span></div>
          </div>
        </div>
      </div>
    </Transition>
  </div>
</template>

<style scoped>
.story { --tone: var(--th-faint, #858594); --ink: var(--th-dim, #a9a9b6); box-sizing: border-box; min-width: 0; max-width: 100%; background: var(--th-panel, #131317); color: var(--th-text, #ececf1); font-variant-numeric: tabular-nums; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.story.win { --tone: var(--th-acc, #8484fc); --ink: var(--th-acc-hi, #a5a5ff); --on-tone: var(--th-on-acc, #0b0b0e); }
.story.loss { --tone: var(--th-alarm, #f87171); --ink: #fca5a5; --on-tone: var(--th-on-alarm, #0b0b0e); }
.story:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: -1px; }
.story :deep(.wiki-name), .story :deep(.map-name) { text-decoration: underline; text-decoration-color: var(--th-line, rgba(255, 255, 255, .26)); text-underline-offset: 3px; text-decoration-thickness: 1px; }
.story :deep(.wiki-name:hover), .story :deep(.map-name:hover) { color: var(--th-acc-hi, #a5a5ff); text-decoration-color: currentColor; }

time { flex: none; margin-left: auto; font-size: 11px; font-weight: 500; line-height: 19px; color: var(--th-faint, #858594); letter-spacing: 0; text-transform: none; }
.mode { flex: none; font-size: 9.5px; font-weight: 800; letter-spacing: .1em; line-height: 14px; text-transform: uppercase; color: var(--th-on-acc, #0b0b0e); background: var(--th-acc-hi, #c7c7ff); padding: 1px 6px; white-space: nowrap; }

.body { display: flex; gap: 11px; min-width: 0; }
.text { flex: 1; min-width: 0; align-self: center; }
.first { display: flex; gap: 10px; align-items: flex-start; }
.sentence { min-width: 0; font-size: 14px; line-height: 1.35; font-weight: 600; color: var(--th-strong, #fff); }
.you { color: var(--ink); font-weight: 800; }
.second { display: flex; align-items: flex-start; gap: 10px; margin-top: 3px; }
.facts { flex: 1; min-width: 0; padding-top: 3px; font-size: 12px; line-height: 1.55; color: var(--th-dim, #a9a9b6); }
.facts > span + span::before { content: ''; display: inline-block; width: 3px; height: 3px; margin: 0 8px; vertical-align: 3px; background: var(--th-faint, #6d6d7a); }
.took :deep(.wiki-name) { white-space: nowrap; }
.took.hidden { visibility: hidden; }
.took .you { font-weight: 700; }
.toggle { position: relative; flex: none; margin-left: auto; display: inline-flex; align-items: center; gap: 6px; height: 24px; padding: 0 6px 0 8px; font-family: inherit; font-size: 11.5px; font-weight: 600; color: var(--th-text, #d5d5de); border: 1px solid var(--th-line, rgba(255, 255, 255, .18)); background: rgba(0, 0, 0, .22); white-space: nowrap; cursor: pointer; }
.toggle::before { content: ''; position: absolute; inset: -5px -2px; }
.toggle.on { border-color: color-mix(in srgb, var(--th-acc-hi, #a5a5ff) 50%, transparent); }
.toggle:focus-visible { outline: 1px solid var(--th-acc-hi, #a5a5ff); outline-offset: 1px; }
.toggle .skull { color: #f87171; }
.chevron { color: var(--th-acc-hi, #a5a5ff); }
.toggle.on .chevron { transform: rotate(180deg); }

/* the opened part */
.fold { display: grid; grid-template-rows: 1fr; }
.clip { min-height: 0; overflow: hidden; }
.fold-enter-active, .fold-leave-active { transition: grid-template-rows 140ms ease, opacity 140ms ease; }
.fold-enter-from, .fold-leave-to { grid-template-rows: 0fr; opacity: 0; }
@media (prefers-reduced-motion: reduce) { .fold-enter-active, .fold-leave-active { transition: none; } }
.details { display: grid; grid-template-columns: minmax(0, 1fr); gap: 7px; margin-top: 9px; padding-top: 9px; border-top: 1px solid var(--th-line, rgba(255, 255, 255, .09)); }
.slim .details { margin-left: 39px; }
.pictures .details { margin-left: 63px; }
.pair { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.label { flex: none; width: 89px; font-size: 10px; font-weight: 700; letter-spacing: .14em; line-height: 22px; text-transform: uppercase; color: var(--th-dim, #a9a9b6); }
.value { min-width: 0; line-height: 22px; font-size: 12.5px; color: var(--th-text, #ececf1); }
.value small { font-size: 12px; color: var(--th-dim, #a9a9b6); }

/* somebody else's: a grey that stands off the feed, without a colour of its own */
.slim { padding: 9px 11px 10px 10px; border-left: 2px solid var(--th-line, rgba(255, 255, 255, .28)); background: var(--th-raise, #212129); }
.slim:not(.win, .loss) :is(time, .mark) { color: var(--th-dim, #b4b4c0); }
.slim.win, .slim.loss { border-left: 3px solid var(--tone); background: linear-gradient(90deg, color-mix(in srgb, var(--tone) 24%, var(--th-panel, #131317)), color-mix(in srgb, var(--tone) 7%, var(--th-panel, #131317)) 70%); }
.slim.other .sentence { font-size: 13px; font-weight: 500; color: var(--th-text, #d5d5de); }
.mark { flex: none; width: 28px; height: 28px; display: grid; place-items: center; color: var(--ink); border: 1px solid var(--th-line, rgba(255, 255, 255, .11)); box-sizing: border-box; }
/* as wide as a ship, so that every sentence starts at the same place */
.pictures .mark { margin: 0 12px; }
.win .mark, .loss .mark { background: var(--tone); border-color: var(--tone); color: var(--on-tone, #0b0b0e); }

/* the top view from our site, in the tone's colour and broken in two */
.ship { position: relative; flex: none; width: 52px; height: 40px; align-self: center; }
.half { position: absolute; top: -4px; left: 2px; width: 48px; height: 48px; object-fit: contain; }
.defs { position: absolute; }
.lock { margin-right: 4px; vertical-align: -1px; }
.fore { clip-path: polygon(-20% -40%, 60% -40%, 50% 32%, 57% 55%, 42% 140%, -20% 140%); transform: translate(-2px, 1px) rotate(-5deg); }
.aft { clip-path: polygon(60% -40%, 130% -40%, 130% 140%, 42% 140%, 57% 55%, 50% 32%); transform: translate(2px, -1px) rotate(6deg); }

.chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 5px; }
.chip { display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%; padding: 3px 8px 3px 6px; font-size: 12px; font-weight: 600; line-height: 16px; background: rgba(0, 0, 0, .34); }
.chip svg { flex: none; color: var(--th-dim, #a9a9b6); }
.chip.dead svg { color: #f87171; }
.chip.you { color: var(--ink); font-weight: 800; box-shadow: inset 0 0 0 1px var(--tone); background: none; }
.chip.you svg { color: var(--ink); }
.chip.you.dead { background: var(--tone); box-shadow: none; color: var(--on-tone, #0b0b0e); }
.chip.you.dead svg { color: var(--on-tone, #0b0b0e); }

.line { display: flex; align-items: center; gap: 9px; min-height: 28px; padding: 5px 11px 5px 10px; border-left: 2px solid #e5b43c; font-size: 12px; }
.line-icon { flex: none; color: #e5b43c; }
.line-text { min-width: 0; color: var(--th-text, #c9c9d3); }
</style>
