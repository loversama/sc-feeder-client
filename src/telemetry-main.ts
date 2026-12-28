/** The Telemetry page in its own window. */
import { createApp, h } from 'vue';
import './style.css';
import { quietFirstFocus } from './main-window/quiet-focus';
import './telemetry/window.css';
import TelemetryPage from './telemetry/TelemetryPage.vue';
import { loadLearnedPlaces } from './utils/learned-places';

quietFirstFocus();
await loadLearnedPlaces();
const player = (await window.voidlogTelemetry?.takePending().catch(() => null)) ?? null;
createApp({ render: () => h('div', { style: 'height:100vh;background:var(--th-bg, #0b0b0e)' }, [h(TelemetryPage, { active: true, standalone: true, openPlayer: player })]) }).mount('#app');
