/** Compass window entry. The main process sends heading and markers only when they change (at most 10 Hz). */
import { createApp, h, ref } from 'vue';
import CompassStrip from './components/compass/CompassStrip.vue';
import type { CompassState } from '../shared/location/compass';

const api = (window as any).compassApi as { onState(cb: (s: CompassState | null) => void): () => void } | undefined;
const state = ref<CompassState | null>(null);
api?.onState((s) => (state.value = s));

createApp({ setup: () => () => (state.value ? h(CompassStrip, { state: state.value }) : null) }).mount('#compass');
