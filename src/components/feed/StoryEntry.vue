<script setup lang="ts">
/**
 * One kill, death, crash or ship loss. Your own ship stories are a panel with the broken ship, everything else a
 * slim row; a bump is one line. No timers and nothing watched from outside: a hidden feed costs nothing.
 */
import { computed, ref, useId, watch } from 'vue';
import { ShieldOff, Skull, Target, User, Bomb, ArrowRightToLine } from 'lucide-vue-next';
import StoryName from './StoryName.vue';
import StoryPlace from './StoryPlace.vue';
import { noPicture, topViewUrl } from '../../../shared/overlay/overlay-format';
import { heading, people, sentence, toneOf, type Story } from './story';

const props = defineProps<{ story: Story; time: string }>();
const emit = defineEmits<{ open: [] }>();

const tone = computed(() => toneOf(props.story));
const words = computed(() => sentence(props.story));
const who = computed(() => people(props.story));
const rows = computed(() =>
  [
    { label: 'Died aboard', dead: true, list: who.value.died },
    { label: 'Aboard', dead: false, list: who.value.alive },
  ].filter((r) => r.list.length),
);
const moreRow = computed(() => rows.value.length - 1);

/** Your own ship stories get the panel, if there is a picture of the ship. */
const url = computed(() =>
  tone.value !== 'other' && props.story.kind !== 'killed' && props.story.kind !== 'bump' ? topViewUrl(props.story.ship?.id) : null,
);
const failed = ref<string | null>(null);
watch(url, () => (failed.value = null));
const card = computed(() => !!url.value && failed.value !== url.value);
const pictureFailed = () => {
  if (!url.value) return;
  noPicture(url.value);
  failed.value = url.value;
};

const icon = computed(() => {
  switch (props.story.kind) {
    case 'destroyed': return tone.value === 'loss' ? ShieldOff : Target;
    case 'crash': return ShieldOff;
    case 'own-blown': return Bomb;
    default: return Skull;
  }
});
/** The picture in the tone's own colour: grey first (brightened), then that grey times the colour. */
const tint = `story-tint-${useId()}`;
const GREY = '.425 1.43 .144 0 -.075 .425 1.43 .144 0 -.075 .425 1.43 .144 0 -.075 0 0 0 1 0';
const colour = computed(() => {
  const [r, g, b] = tone.value === 'win' ? [0.518, 0.518, 0.988] : [0.973, 0.443, 0.443];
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

  <div v-else class="story" :class="[tone, card ? 'card' : 'slim']" role="button" tabindex="0" @click="emit('open')" @keydown.enter="key" @keydown.space="key">
    <div v-if="card" class="head">
      <i class="diamond" aria-hidden="true"></i>
      <span class="head-place" :title="story.place?.name"><StoryPlace v-if="story.place" :named="story.place" kind="place" /><template v-else>{{ heading(story) }}</template></span>
      <i class="hatch" aria-hidden="true"></i>
      <span v-if="story.mode" class="mode">Arena Commander</span>
      <time>{{ time }}</time>
    </div>

    <div class="body">
      <div v-if="card" class="ship" aria-hidden="true">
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
          <time v-if="!card">{{ time }}</time>
        </div>
        <div v-if="story.cause || story.weapon || (!card && (story.place || story.mode))" class="facts">
          <span v-if="story.cause">{{ story.cause }}</span>
          <span v-if="story.weapon" class="fact">with <StoryPlace :named="story.weapon" kind="item" /></span>
          <span v-if="!card && story.place" class="fact"><StoryPlace :named="story.place" kind="place" /></span>
          <span v-if="!card && story.mode" class="fact"><span class="mode">Arena Commander</span></span>
        </div>
      </div>
    </div>

    <div v-if="rows.length" class="people">
      <div v-for="(row, r) in rows" :key="row.label" class="row">
        <span class="label">{{ row.label }}</span>
        <span class="chips">
          <span v-for="p in row.list" :key="p.you ? '\u0000you' : p.name" class="chip" :class="{ you: p.you, dead: row.dead }">
            <Skull v-if="row.dead" :size="12" aria-hidden="true" /><User v-else :size="12" aria-hidden="true" />
            <span v-if="p.you">You</span><StoryName v-else :person="p" />
          </span>
          <button v-if="who.more && r === moreRow" class="chip more" @click.stop="emit('open')">+{{ who.more }} more</button>
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.story { --tone: #858594; --ink: #a9a9b6; box-sizing: border-box; min-width: 0; max-width: 100%; background: #131317; color: #ececf1; font-variant-numeric: tabular-nums; text-align: left; cursor: pointer; overflow-wrap: anywhere; }
.story.win { --tone: #8484fc; --ink: #a5a5ff; }
.story.loss { --tone: #f87171; --ink: #fca5a5; }
.story:focus-visible { outline: 1px solid #a5a5ff; outline-offset: -1px; }
.story :deep(.wiki-name), .story :deep(.map-name) { text-decoration: underline; text-decoration-color: rgba(255, 255, 255, .26); text-underline-offset: 3px; text-decoration-thickness: 1px; }
.story :deep(.wiki-name:hover), .story :deep(.map-name:hover) { color: #a5a5ff; text-decoration-color: currentColor; }

time { flex: none; margin-left: auto; font-size: 11px; font-weight: 500; line-height: 19px; color: #858594; letter-spacing: 0; text-transform: none; }
.mode { flex: none; font-size: 9.5px; font-weight: 800; letter-spacing: .1em; line-height: 14px; text-transform: uppercase; color: #0b0b0e; background: #c7c7ff; padding: 1px 6px; white-space: nowrap; }

.body { display: flex; gap: 11px; min-width: 0; }
.text { flex: 1; min-width: 0; }
.first { display: flex; gap: 10px; align-items: flex-start; }
.sentence { min-width: 0; font-size: 14px; line-height: 1.35; font-weight: 600; color: #fff; }
.you { color: var(--ink); font-weight: 800; }
.facts { margin-top: 3px; display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 12px; line-height: 1.35; color: #a9a9b6; }
.facts > span { min-width: 0; }
.facts > span + span::before { content: ''; display: inline-block; width: 3px; height: 3px; margin-right: 8px; vertical-align: middle; background: #6d6d7a; }

/* slim: everybody else, on foot, and a ship without a picture */
.slim { padding: 9px 11px 10px 10px; border-left: 2px solid rgba(255, 255, 255, .16); }
.slim.win, .slim.loss { border-left: 3px solid var(--tone); background: linear-gradient(90deg, color-mix(in srgb, var(--tone) 24%, #131317), color-mix(in srgb, var(--tone) 7%, #131317) 70%); }
.slim.other .sentence { font-size: 13px; font-weight: 500; color: #d5d5de; }
.mark { flex: none; width: 28px; height: 28px; display: grid; place-items: center; color: var(--ink); border: 1px solid rgba(255, 255, 255, .11); box-sizing: border-box; }
.win .mark, .loss .mark { background: var(--tone); border-color: var(--tone); color: #0b0b0e; }

/* card: your own ship stories */
.card { --edge: color-mix(in srgb, var(--tone) 42%, #131317); margin: 2px 0; border: 1px solid var(--edge); clip-path: polygon(10px 0, 100% 0, 100% calc(100% - 10px), calc(100% - 10px) 100%, 0 100%, 0 10px); background: linear-gradient(135deg, var(--edge) 7.5px, transparent 0), linear-gradient(-45deg, var(--edge) 7.5px, transparent 0), #131317; }
.head { display: flex; align-items: center; gap: 8px; height: 25px; padding: 0 11px 0 13px; font-size: 10px; font-weight: 800; letter-spacing: .16em; text-transform: uppercase; color: var(--ink); background: linear-gradient(90deg, color-mix(in srgb, var(--tone) 30%, transparent), color-mix(in srgb, var(--tone) 9%, transparent)); white-space: nowrap; }
.head time { color: #c3c3cd; }
.head .mode { margin-left: auto; }
.head .mode + time { margin-left: 0; }
.diamond { flex: none; width: 6px; height: 6px; background: var(--tone); transform: rotate(45deg); }
.head-place { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; padding: 3px 0; }
.hatch { flex: 1 1 0; min-width: 0; max-width: 110px; height: 8px; background: repeating-linear-gradient(115deg, color-mix(in srgb, var(--tone) 55%, transparent) 0 1px, transparent 1px 6px); mask-image: linear-gradient(90deg, #000, transparent); }
.card .body { align-items: center; gap: 13px; padding: 8px 12px 9px 11px; }

/* the top view from our site, in the tone's colour and broken in two */
.ship { position: relative; flex: none; width: 86px; height: 62px; }
.half { position: absolute; top: -5px; left: 4px; width: 72px; height: 72px; object-fit: contain; }
.defs { position: absolute; }
.fore { clip-path: polygon(-20% -40%, 60% -40%, 50% 32%, 57% 55%, 42% 140%, -20% 140%); transform: translate(-3px, 1px) rotate(-5deg); }
.aft { clip-path: polygon(60% -40%, 130% -40%, 130% 140%, 42% 140%, 57% 55%, 50% 32%); transform: translate(4px, -1px) rotate(6deg); }

.people { margin-top: 8px; display: flex; flex-direction: column; gap: 6px; }
.slim .people { margin-left: 39px; }
.card .people { margin: 0; padding: 0 12px 10px 13px; }
.row { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.label { flex: none; width: 89px; font-size: 10px; font-weight: 700; letter-spacing: .14em; line-height: 22px; text-transform: uppercase; color: #a9a9b6; }
.chips { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; gap: 5px; }
.chip { display: inline-flex; align-items: center; gap: 5px; min-width: 0; max-width: 100%; padding: 3px 8px 3px 6px; font-size: 12px; font-weight: 600; line-height: 16px; background: rgba(0, 0, 0, .34); }
.chip svg { flex: none; color: #a9a9b6; }
.chip.dead svg { color: #f87171; }
.chip.you { color: var(--ink); font-weight: 800; box-shadow: inset 0 0 0 1px var(--tone); background: none; }
.chip.you svg { color: var(--ink); }
.chip.you.dead { background: var(--tone); box-shadow: none; color: #0b0b0e; }
.chip.you.dead svg { color: #0b0b0e; }
.chip.more { border: 0; padding-left: 8px; font-family: inherit; color: #a9a9b6; cursor: pointer; }

.line { display: flex; align-items: center; gap: 9px; min-height: 28px; padding: 5px 11px 5px 10px; border-left: 2px solid #e5b43c; font-size: 12px; }
.line-icon { flex: none; color: #e5b43c; }
.line-text { min-width: 0; color: #c9c9d3; }
</style>
