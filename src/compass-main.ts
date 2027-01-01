/**
 * Compass window entry. The main process sends what to show only when it changes (at most 10 Hz): the strip alone,
 * or, while a route runs, the strip with the step box under it (compass/route-box.ts). Without any direction the
 * strip rests and the people are a list under it.
 */
import { createApp, h, ref, Transition } from 'vue';
import CompassList from './components/compass/CompassList.vue';
import CompassStrip from './components/compass/CompassStrip.vue';
import { RouteBox } from './compass/route-box';
import type { CompassState } from '../shared/location/compass';
import type { RouteBoxState } from '../shared/location/route-words';

type Message = { compass: CompassState | null; route: RouteBoxState | null; note?: string | null; less: boolean; zoom: number };

const api = (window as any).compassApi as { onState(cb: (s: Message) => void): () => void } | undefined;
const strip = ref<CompassState | null>(null);
const list = ref<CompassState | null>(null);
const under = ref(false);
/** A line about the position, by the compass; a route's box carries it itself. */
const note = ref('');
/** The list stands under a resting strip. */
const listOf = (s: CompassState | null | undefined) => (s && s.strip === 'none' && s.markers.length ? s : null);
const host = document.getElementById('route')!;
let box: RouteBox | null = null;
let going = false;
let latest: Message | null = null;

function show(m: Message): void {
  latest = m;
  document.body.style.transform = m.zoom === 1 ? '' : `scale(${m.zoom})`;
  under.value = !!m.route;
  note.value = m.route ? '' : (m.note ?? '');
  // not while the box folds away: it stands where the list would
  list.value = m.route || !box ? listOf(m.compass) : null;
  // a list alone has no strip above it
  const drawn = m.compass?.list ? null : m.compass;
  if (m.route) {
    going = false;
    strip.value = null;
    box ??= new RouteBox(host);
    box.setLess(m.less || matchMedia('(prefers-reduced-motion: reduce)').matches);
    box.compass(drawn);
    box.route(m.route);
    return;
  }
  if (!box) {
    strip.value = drawn;
    return;
  }
  if (drawn) box.compass(drawn);
  if (going) return;
  // the box folds away first; then the strip stands alone again
  going = true;
  void box.hide().then(() => {
    if (!going) return;
    going = false;
    box?.destroy();
    box = null;
    strip.value = latest?.compass && !latest.compass.list ? latest.compass : null;
    list.value = listOf(latest?.compass);
  });
}
api?.onState(show);

createApp({ setup: () => () => h(Transition, { name: 'strip', appear: true }, () => (strip.value ? h(CompassStrip, { state: strip.value }) : null)) }).mount('#compass');
createApp({ setup: () => () => (list.value ? h(CompassList, { state: list.value, under: under.value }) : null) }).mount('#list');
createApp({ setup: () => () => (note.value ? h('div', { class: ['note', { alone: !strip.value && !list.value }] }, note.value) : null) }).mount('#note');
