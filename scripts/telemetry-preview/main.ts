/** ?scene=flight|quantum|foot|damaged|dead|nogame|…  &view=pilot|crew|…  &play=20 (frames a second) */
import { createApp, h } from 'vue';
import '../../src/style.css';
import type { VoidlogTelemetryApi } from '../../src/types/telemetry-page';
import { startScene } from './scenes';

const q = new URLSearchParams(location.search);
localStorage.clear();
if (q.get('view')) localStorage.setItem('telemetry.view', q.get('view')!);
const { feed } = startScene(q.get('scene') ?? 'flight', { play: Number(q.get('play')) || undefined });
let onFrame: Parameters<VoidlogTelemetryApi['onFrame']>[0] = () => {};
const people = q.get('people') ? [{ userId: 'u1', username: 'TestPilot', org: 'TESTORG', ship: 'Cutlass Black', receivedAt: new Date().toISOString() }] : [];
window.voidlogTelemetry = {
  get: async () => structuredClone(feed.snapshot()),
  subscribe: (v) => feed.subscribe(1, (f) => onFrame(structuredClone(f)), v),
  unsubscribe: () => feed.unsubscribe(1),
  onFrame: (cb) => ((onFrame = cb), () => {}),
  open: async () => true,
  takePending: async () => null,
  onShow: () => () => {},
  live: async () => true,
  onLive: () => () => {},
  people: async () => people,
  watch: async () => {},
  onPerson: () => () => {},
  popout: async () => true,
  popoutState: async () => ({ open: false, onTop: false }),
  setOnTop: async (on) => on,
  onPopoutChanged: () => () => {},
};
(window as any).logMonitorApi = { invoke: async () => ({ ok: true }) };
(window as any).__feed = feed;

const { default: TelemetryPage } = await import('../../src/telemetry/TelemetryPage.vue');
createApp({ render: () => h('div', { style: 'height:100vh' }, [h(TelemetryPage, { active: true })]) }).mount('#app');
document.documentElement.dataset.ready = '1';
