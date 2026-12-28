/**
 * The live preview in Settings > General > Appearance: two of the real panels with a made-up ship, dressed in the
 * theme named in the address (#drake), whatever the app itself wears. It reads nothing and nothing here can be clicked.
 */
import { createApp, defineComponent, h, ref } from 'vue';
import './telemetry/theme.css';
import ShipWidget from './telemetry/widgets/ShipWidget.vue';
import SystemsWidget from './telemetry/widgets/SystemsWidget.vue';
import { provideTelemetry } from './telemetry/useTelemetry';
import type { TelemetryPageFrame } from '../shared/telemetry/page-types';
import type { VoidlogTelemetryApi } from './types/telemetry-page';
import { shipForPreview } from './components/settings/preview-ship';

const ID = /^[a-z-]+$/;
const id = () => location.hash.slice(1);
const links = () => [...document.querySelectorAll<HTMLLinkElement>('link[data-look]')];

/** The new style is there before the old one goes, so the preview never shows a third look in between. */
function dress(): void {
  const now = id();
  const wear = (keep: HTMLLinkElement | null) => {
    // moved on, or taken out by a twin that came first (a click on another look asks for it twice)
    if (id() !== now || (keep && !keep.isConnected)) return keep?.remove();
    links().forEach((l) => l !== keep && l.remove());
    if (keep) document.documentElement.dataset.theme = now;
    else document.documentElement.removeAttribute('data-theme');
    window.dispatchEvent(new Event('voidlog:theme'));
  };
  if (now === 'default' || !ID.test(now)) return wear(null);
  const next = document.createElement('link');
  next.rel = 'stylesheet';
  next.dataset.look = now;
  next.href = `./themes/${now}.css`;
  next.onload = () => wear(next);
  next.onerror = () => next.isConnected && wear(null);
  document.head.append(next);
}

const ship = ref(shipForPreview(id()));
const frame = (): TelemetryPageFrame => ({
  at: Date.now(), lastFrameAt: Date.now(), status: 'streaming', channel: 'LIVE', fps: 60, local: null,
  setup: { gameRunning: true, cfgEnabled: true, error: null }, snapshot: ship.value,
} as TelemetryPageFrame);
let show: (f: TelemetryPageFrame) => void = () => {};
// `provideTelemetry` asks this window's bridge; a frame inside Settings has none, so this one answers
(window as { voidlogTelemetry?: Partial<VoidlogTelemetryApi> }).voidlogTelemetry = {
  get: async () => frame(),
  onFrame: (cb: (f: TelemetryPageFrame) => void) => ((show = cb), () => {}),
  onPerson: () => () => {},
  subscribe: () => {},
  unsubscribe: () => {},
  watch: () => {},
} as unknown as VoidlogTelemetryApi;

const Preview = defineComponent({
  setup() {
    provideTelemetry(ref(true));
    return () => h('div', { class: 'tl preview' }, [h(ShipWidget), h(SystemsWidget, { class: 'second' })]);
  },
});
const css = document.createElement('style');
css.textContent = `
  html, body { margin: 0; height: 100%; overflow: hidden; background: var(--th-bg, #0b0b0e); }
  #app { height: 100%; }
  .preview { box-sizing: border-box; height: 100%; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; padding: 8px; pointer-events: none; }
  @media (max-width: 560px) { .preview { grid-template-columns: minmax(0, 1fr); } .preview .second { display: none; } }
`;
document.head.append(css);
dress();
createApp(Preview).mount('#app');
window.addEventListener('hashchange', () => {
  dress();
  ship.value = shipForPreview(id());
  show(frame());
});
setInterval(() => show(frame()), 1000); // a frame that stays the same would soon read as a silent game
