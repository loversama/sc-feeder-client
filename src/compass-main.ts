/**
 * Compass window entry. The main process sends what to show only when it changes (at most 10 Hz): the strip alone,
 * or, while a route runs, the strip with the step box under it (compass/route-box.ts). Without a heading there is no
 * strip: the people are a list, under the box when there is one.
 */
import { createApp, h, ref } from 'vue';
import CompassList from './components/compass/CompassList.vue';
import CompassStrip from './components/compass/CompassStrip.vue';
import { RouteBox } from './compass/route-box';
import type { CompassState } from '../shared/location/compass';
import type { RouteBoxState } from '../shared/location/route-words';

type Message = { compass: CompassState | null; route: RouteBoxState | null; less: boolean; zoom: number };

const api = (window as any).compassApi as { onState(cb: (s: Message) => void): () => void } | undefined;
const strip = ref<CompassState | null>(null);
const list = ref<CompassState | null>(null);
const under = ref(false);
/** The strip only with a heading. */
const withHeading = (s: CompassState | null | undefined) => (s && s.heading !== null ? s : null);
const withoutHeading = (s: CompassState | null | undefined) => (s && s.heading === null ? s : null);
const host = document.getElementById('route')!;
let box: RouteBox | null = null;
let going = false;
let latest: Message | null = null;

function show(m: Message): void {
  latest = m;
  document.body.style.transform = m.zoom === 1 ? '' : `scale(${m.zoom})`;
  under.value = !!m.route;
  // not while the box folds away: it stands where the list would
  list.value = m.route || !box ? withoutHeading(m.compass) : null;
  if (m.route) {
    going = false;
    strip.value = null;
    box ??= new RouteBox(host);
    box.setLess(m.less || matchMedia('(prefers-reduced-motion: reduce)').matches);
    box.compass(m.compass?.heading ?? null, m.compass?.markers ?? []);
    box.route(m.route);
    return;
  }
  if (!box) {
    strip.value = withHeading(m.compass);
    return;
  }
  if (m.compass) box.compass(m.compass.heading, m.compass.markers);
  if (going) return;
  // the box folds away first; then the strip stands alone again
  going = true;
  void box.hide().then(() => {
    if (!going) return;
    going = false;
    box?.destroy();
    box = null;
    strip.value = withHeading(latest?.compass);
    list.value = withoutHeading(latest?.compass);
  });
}
api?.onState(show);

createApp({ setup: () => () => (strip.value ? h(CompassStrip, { state: strip.value }) : null) }).mount('#compass');
createApp({ setup: () => () => (list.value ? h(CompassList, { state: list.value, under: under.value }) : null) }).mount('#list');
