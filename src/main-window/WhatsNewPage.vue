<script setup lang="ts">
/**
 * The news of this version (shared/whats-new), over the content area of the main window. The pictures come from the
 * website; one that can't be loaded leaves only its words. Trying a look changes the picture and nothing else.
 */
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { alsoOf, PICTURES, releaseFor, topicsOf, type ThemeChoice } from '../../shared/whats-new';

const props = defineProps<{ version: string; /** Puts a look on. Without it the looks can only be seen. */ useTheme?: (id: string) => void }>();
const emit = defineEmits<{ done: []; earlier: []; /** all looks, in the settings */ looks: [] }>();

const release = computed(() => releaseFor(props.version));
const themes = computed(() => (release.value?.themes?.on ? release.value.themes : null));
const topics = computed(() => (release.value ? topicsOf(release.value) : []));
const also = computed(() => (release.value ? alsoOf(release.value) : []));
const url = (file: string) => `${PICTURES}${release.value?.version}/${file}`;

const failed = reactive(new Set<string>());
/** Two pictures belong together: both or none. */
const shown = (files: string[]) => (files.some((f) => failed.has(f)) ? [] : files);

const look = ref<ThemeChoice | null>(null);
watch(themes, (t) => (look.value = t?.choices.find((c) => c.id === t.first) ?? t?.choices[0] ?? null), { immediate: true });
const used = ref('');
const use = () => {
  if (!look.value) return;
  props.useTheme?.(look.value.id);
  used.value = look.value.id;
};
/** Escape closes it from anywhere but the search field, which has its own. */
const key = (e: KeyboardEvent) => {
  if (e.key === 'Escape' && !(e.target instanceof HTMLInputElement)) emit('done');
};
onMounted(() => window.addEventListener('keydown', key));
onBeforeUnmount(() => window.removeEventListener('keydown', key));
/** The short lines take what is left of the last row. */
const rest = computed(() => 4 - (((themes.value ? 4 : 0) + topics.value.length) % 4));
/** Few topics, or words without pictures, keep their own height and don't stretch over the window. */
const few = computed(() => (themes.value ? 4 : 0) + topics.value.length < 8 || !(look.value && themes.value && shown([look.value.picture]).length) && !topics.value.some((t) => shown(t.pictures).length));
</script>

<template>
  <section v-if="release" class="wn" aria-labelledby="wn-title" data-test="whats-new">
    <header>
      <h1 id="wn-title">What's new in {{ release.version }}</h1>
      <button type="button" class="go" data-test="done" @click="emit('done')">Done</button>
    </header>

    <div class="grid" :class="{ few }">
      <article v-if="themes" class="hero">
        <div v-if="look && shown([look.picture]).length" class="pic"><img :key="look.id" :src="url(look.picture)" :alt="`The Pilot page, ${look.name}`" @error="failed.add(look.picture)" /></div>
        <div class="words">
          <h2>{{ themes.title }}</h2>
          <p>{{ themes.text }}</p>
          <p v-if="themes.more">{{ themes.more }}</p>
          <div class="looks" role="group" aria-label="Looks">
            <button v-for="c in themes.choices" :key="c.id" type="button" :aria-pressed="look?.id === c.id" @click="look = c">{{ c.name }}</button>
            <button v-if="useTheme" type="button" @click="emit('looks')">All themes</button>
          </div>
          <div v-if="useTheme && look" class="act">
            <button type="button" class="go" @click="use">Use {{ look.name }}</button>
            <p role="status">{{ used === look.id ? `${look.name} is on.` : 'Nothing changes until you press this.' }}</p>
          </div>
        </div>
      </article>

      <article v-for="t in topics" :key="t.title">
        <div v-if="shown(t.pictures).length" class="pic" :class="t.keep"><img v-for="p in t.pictures" :key="p" :src="url(p)" alt="" @error="failed.add(p)" /></div>
        <div class="words">
          <h2>{{ t.title }}</h2>
          <p>{{ t.text }}</p>
          <p v-if="t.more">{{ t.more }}</p>
        </div>
      </article>

      <article v-if="also.length" class="also" :style="{ '--rest': rest }">
        <div class="words">
          <h2>Also new</h2>
          <ul><li v-for="a in also" :key="a">{{ a }}</li></ul>
        </div>
      </article>
    </div>

    <footer>
      <span>Find this page again under Settings, About.</span>
      <button type="button" class="link" @click="emit('earlier')">Earlier versions</button>
    </footer>
  </section>
</template>

<style scoped>
.wn { display: flex; flex-direction: column; padding: 16px 24px 12px; overflow-y: auto; background: var(--th-bg, #0b0b0e); color: var(--th-text, #ececf1); font-size: 13px; line-height: 1.45; }
h1, h2, p, ul { margin: 0; }
button { background: none; border: 0; padding: 0; color: inherit; font: inherit; cursor: pointer; }
button:focus-visible { outline: 2px solid var(--th-acc-hi, #a5a5ff); outline-offset: 2px; }
header { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 14px; }
h1 { font-size: 24px; line-height: 1.25; font-weight: 700; letter-spacing: -0.01em; color: var(--th-strong, #fff); }
.go { flex: none; padding: 9px 20px; background: var(--th-acc, #8484fc); color: var(--th-on-acc, #0b0b0e); font-weight: 700; clip-path: polygon(0 0, 100% 0, 100% calc(100% - 9px), calc(100% - 9px) 100%, 0 100%); }
.go:hover { background: var(--th-acc-hi, #a5a5ff); }
/* its corner is cut off, an outline outside it would be too */
.go:focus-visible { outline: 2px solid #0b0b0e; outline-offset: -5px; }
header .go { padding-inline: 28px; }

.grid { flex: 1 0 auto; display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: auto; gap: 12px; }
article { container-type: inline-size; display: flex; flex-direction: column; min-width: 0; background: var(--th-panel, #131317); border: 1px solid var(--th-line, rgba(255, 255, 255, 0.1)); }
.hero { grid-column: span 2; grid-row: span 2; }
.also { grid-column: span var(--rest); }
/* As high as its width asks for, higher where its row has room: a picture is never cut flat, nor so high that its sides go. */
.pic { flex: 1 0 auto; aspect-ratio: 2.5; min-height: 0; max-height: 49cqw; contain: size; display: flex; gap: 1px; overflow: hidden; background: var(--th-panel, #0e1016); }
.pic img { flex: 1; width: 0; min-width: 0; height: 100%; object-fit: cover; }
.pic.top img { object-position: 50% 0; }
.hero .pic { aspect-ratio: 3.1; max-height: none; }
.hero .pic img { object-position: 0 0; }
.words { flex: none; padding: 10px 14px 12px; }
h2 { margin-bottom: 2px; font-size: 15px; line-height: 1.35; font-weight: 700; color: var(--th-strong, #fff); }
.words p, li { color: var(--th-dim, #b9b9c4); }
.hero .words, .also .words { padding: 14px 16px 16px; }
.hero h2 { font-size: 20px; }
.looks { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.looks button { padding: 5px 10px; border: 1px solid var(--th-line, rgba(255, 255, 255, 0.14)); font-size: 12px; font-weight: 600; color: var(--th-dim, #c9c9d2); }
.looks button:hover { color: var(--th-strong, #fff); border-color: rgba(255, 255, 255, 0.35); }
.looks button[aria-pressed='true'] { color: var(--th-strong, #fff); border-color: var(--th-acc, #8484fc); background: color-mix(in srgb, var(--th-acc, rgb(132, 132, 252)) 16%, transparent); }
.act { display: flex; align-items: center; gap: 14px; margin-top: 12px; }
ul { margin-top: 6px; padding: 0; list-style: none; }
li + li { margin-top: 7px; padding-top: 7px; border-top: 1px solid var(--th-line, rgba(255, 255, 255, 0.08)); }
footer { flex: none; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 4px 16px; padding-top: 12px; font-size: 12.5px; color: var(--th-dim, #a1a1ae); }
.link { color: var(--th-acc-hi, #a5a5ff); text-decoration: underline; text-underline-offset: 3px; }
.link:hover { color: var(--th-strong, #fff); }

@media (min-width: 1700px) and (min-height: 960px) {
  .wn { padding: 24px 32px 16px; font-size: 15px; }
  h1 { font-size: 30px; }
  h2 { font-size: 18px; }
  .hero h2 { font-size: 26px; }
  .grid { gap: 16px; }
  .words { padding: 14px 18px 16px; }
  .looks button { padding: 6px 13px; font-size: 13.5px; }
  footer { font-size: 14px; }
}
.few { flex: none; grid-auto-rows: auto; }
.few article:not(.hero) .pic { flex: none; aspect-ratio: 2.2; }
/* Two in a row, then one: and the page scrolls. */
@media (max-width: 1079px) {
  .grid { flex: none; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: auto; }
  .hero { grid-row: auto; }
  .also { grid-column: 1 / -1; }
  .pic { flex: none; aspect-ratio: 2.2; }
  .hero .pic { flex: none; aspect-ratio: 2.4; }
}
@media (max-width: 619px) {
  .wn { padding-inline: 14px; }
  .grid { grid-template-columns: minmax(0, 1fr); }
  .hero { grid-column: auto; }
  .hero .pic { aspect-ratio: 1.7; }
}
</style>
