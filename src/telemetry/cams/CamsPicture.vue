<script setup lang="ts">
/**
 * One person's cam, at any size: the newest picture, whose it is and how old it is, decoded and drawn once. Without a
 * picture it is a dark grey rectangle that reads NO SIGNAL, and never says why. It only shows: whoever holds `cams`
 * fetches, and only for people on screen.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { camStamp, type Cam } from './rules/cams';
import { useWallClock } from './rules/clock';
import { drawCam } from './rules/lens';
import { WORD, type State } from './rules/room';

/**
 * `cams`: everybody's, by id. The panel around it does not have to know when a new picture comes. `name`: written on
 * the picture. `state`: how the person is; `lost` means an old picture says nothing any more.
 */
const props = withDefaults(defineProps<{ cams: Map<string, Cam>; id: string; name?: string; state?: State; effect?: boolean; small?: boolean; /** The state is said beside the picture, so not on it. */ quiet?: boolean; /** Without a picture, a low strip with a camera sign: the ring or figure stands under it. */ strip?: boolean }>(), { name: '', state: 'ok', effect: false, small: false, quiet: false, strip: false });
const canvas = ref<HTMLCanvasElement | null>(null);
const cam = () => props.cams.get(props.id);
/** No entry: NO SIGNAL, in whatever room the panel gives it. */
const kind = computed(() => cam()?.kind ?? 'lost');
const word = computed(() => (props.quiet || props.state === 'lost' ? '' : WORD[props.state]));
/** Written only when the words change. */
const stamp = ref('');
const time = ref('');
function say(now = Date.now()) {
  const c = cam();
  if (!c) return;
  const [s, t] = [camStamp(c, now), new Date(c.at).toLocaleTimeString('en-GB')];
  if (s !== stamp.value) stamp.value = s;
  if (t !== time.value) time.value = t;
}
let picture: ImageBitmap | null = null;
let drawn = 0;
/** The first pictures after a gap tear a little, as a real cam does. */
let torn = 2;
let gone = false;
const clock = useWallClock();

function paint() {
  const c = canvas.value;
  if (gone || !c || !picture || !c.clientWidth) return;
  const k = Math.min(1.5, window.devicePixelRatio || 1, 1280 / c.clientWidth);
  const [w, h] = [Math.round(c.clientWidth * k), Math.round(c.clientHeight * k)];
  if (c.width !== w || c.height !== h) [c.width, c.height] = [w, h];
  drawCam(c, picture, { effect: props.effect, dead: props.state === 'dead', glitch: torn > 0 && !clock.still.value && kind.value === 'live' });
  if (torn) torn--;
}
async function take() {
  const c = cam();
  say();
  // gone, late or switched off: the last picture leaves memory and the screen, and never flashes back
  if (!c || c.kind === 'lost') {
    torn = 2;
    picture?.close();
    picture = null;
    if (canvas.value) canvas.value.width = 0;
    return;
  }
  try {
    const next = await createImageBitmap(c.blob);
    // A newer one was quicker, or the panel is gone.
    if (gone || c.seq < drawn) return next.close();
    drawn = c.seq;
    picture?.close();
    picture = next;
    clock.draw(paint);
  } catch {
    // a broken picture: the one before stays, with its age
  }
}
watch(() => cam()?.seq, take);
watch(() => [props.effect, props.state], paint);

let ro: ResizeObserver | undefined;
let leave: (() => void) | undefined;
onMounted(() => {
  ro = new ResizeObserver(paint);
  if (canvas.value) ro.observe(canvas.value);
  leave = clock.look(say);
  void take();
});
onBeforeUnmount(() => {
  gone = true;
  leave?.();
  ro?.disconnect();
  picture?.close();
});
</script>

<template>
  <span class="cam" :class="{ small, strip }">
    <canvas v-show="kind !== 'lost'" ref="canvas" aria-hidden="true" />
    <span v-if="kind === 'lost'" :title="small ? 'No signal' : undefined" class="none" :class="{ 'cam-named': name && !small }" role="img" aria-label="No signal"><svg v-if="strip" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h12v10H3zM15 11l6-3v8l-6-3M3 3l18 18" /></svg><b>No signal</b></span>
    <b v-if="name" class="name">{{ name }}</b>
    <span :title="small ? stamp : undefined" v-if="kind !== 'lost'" class="stamp" :class="kind"><i v-if="kind === 'live'" />{{ stamp }}</span>
    <span v-if="kind !== 'lost' && !small" class="time">{{ time }}</span>
    <span v-if="word" class="word">{{ word }}</span>
  </span>
</template>

<style scoped>
.cam { container: cam / size; position: relative; display: block; min-width: 0; min-height: 0; overflow: hidden; background: #050507; font-size: clamp(11px, 4.6cqh, 15px); color: #fff; }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
.name, .stamp, .time, .word { position: absolute; max-width: calc(100% - 16px); padding: 0.25em 0.45em; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: rgba(5, 5, 7, 0.62); }
.name { left: 8px; top: 8px; max-width: calc(100% - 8em); font-size: 1.15em; font-weight: 800; }
.stamp { right: 8px; top: 8px; display: flex; align-items: center; gap: 0.4em; font-weight: 700; font-size: 0.9em; letter-spacing: 0.04em; font-variant-numeric: tabular-nums; } .stamp i { width: 0.6em; height: 0.6em; border-radius: 50%; background: var(--tl-acc-hi); } .stamp.still { color: var(--tl-text); }
.time { left: 8px; bottom: 8px; font: 600 0.9em/1.2 ui-monospace, Consolas, monospace; }
.word { right: 8px; bottom: 8px; font-weight: 800; font-size: 1.15em; letter-spacing: 0.12em; text-transform: uppercase; background: var(--tl-alarm); color: var(--tl-on-alarm); }
.none { position: absolute; inset: 0; display: grid; place-content: center; background: #1b1b20; } .none b { font-size: clamp(11px, 5.4cqw, 24px); font-weight: 700; letter-spacing: 0.2em; margin-right: -0.2em; text-transform: uppercase; white-space: nowrap; color: #a1a1ae; } .small .none b { font-size: 10px; letter-spacing: 0.08em; margin-right: -0.08em; }
/* the strip: as high as it is given, the words never cut; too narrow for both, the sign goes first */
.cam.strip { container-type: inline-size; } .strip .none { display: flex; align-items: center; justify-content: center; gap: 7px; }
.strip .none b { font-size: 11px; letter-spacing: 0.18em; margin: 0; padding: 0; white-space: nowrap; line-height: 1; } .strip .none svg { flex: none; width: 15px; height: 15px; fill: none; stroke: #a1a1ae; stroke-width: 1.8; }
@container cam (max-width: 130px) { .strip .none svg { display: none; } .strip .none b { letter-spacing: 0.08em; } }
/* too small for words: a dot says live, an empty grey field says no signal (the words are there on hover) */
@container cam (max-width: 80px) { .none b, .small .none b, .stamp { font-size: 0; letter-spacing: 0; } .stamp { padding: 3px; gap: 0; } .stamp i { width: 6px; height: 6px; } .stamp.still { display: none; } .name, .word { display: none; } }
@container cam (max-width: 250px) { .time { display: none; } .name { max-width: calc(100% - 16px); } .stamp { top: auto; bottom: 8px; } .word { bottom: calc(14px + 1.7em); } }
.small { font-size: 11px; } .small .name { left: 4px; top: 4px; max-width: calc(100% - 8px); } .small .stamp { right: 4px; top: auto; bottom: 4px; } .small .word { left: 4px; right: auto; bottom: 4px; }
@container cam (max-width: 112px) or (max-height: 76px) { .none b { font-size: 10px; letter-spacing: 0.08em; margin: 0; padding: 0 2px; white-space: normal; text-align: center; line-height: 1.15; } }
@container cam (max-height: 76px) { .cam-named { place-content: end center; padding-bottom: 3px; } }
/* A narrow, tall tile has room for a long name on two lines. */
@container cam (max-width: 250px) and (min-height: 100px) { .name { display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; white-space: normal; } }
</style>
